/*
 * 游戏云存档
 * ------------------------------------------------------------------
 * 用法：给 <body> 加属性即可自动挂载
 *   data-cloud-game="match3" data-cloud-label="消消乐" data-cloud-prefix="wza.match3"
 * 数据路径：saves/{用户id}/{game}.json
 * 权限：登录用户只能读写自己目录（.acl 中的 /saves/{userid}(/.*)? 规则），
 *       管理员可读全部目录，未登录访客不能读写。
 */
(function () {
    'use strict';

    var GAME_ROOT = 'saves/';
    var HASH_KEY = 'wza.cloudsave.last.';
    var AUTO_KEY = 'wza.cloudsave.auto.';
    var POLL_MS = 30000;

    var mounted = {};

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function notify(type, detail) {
        try { document.dispatchEvent(new CustomEvent('wza-cloud-' + type, { detail: detail || null })); } catch (error) { /* ignore */ }
    }

    function toast(message, kind) {
        var node = el('div', 'wza-toast' + (kind === 'error' ? ' wza-toast--error' : ''), message);
        node.setAttribute('role', 'status');
        document.body.appendChild(node);
        node.classList.add('is-visible');
        setTimeout(function () {
            node.classList.remove('is-visible');
            setTimeout(function () { node.remove(); }, 260);
        }, kind === 'error' ? 5200 : 3400);
    }

    function fmt(ms) {
        var value = Number(ms) || 0;
        if (!value) return '从未';
        return new Date(value).toLocaleString('zh-CN', {
            month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
        });
    }

    function currentUser() {
        return window.ReoriDB ? ReoriDB.getUser() : null;
    }

    function userId() {
        var user = currentUser() || {};
        return String(user.id || user.userid || user.uid || user.username || '');
    }

    function storageKeys(prefix) {
        var keys = [];
        try {
            for (var index = 0; index < window.localStorage.length; index += 1) {
                var key = window.localStorage.key(index);
                if (key && key.indexOf(prefix) === 0) keys.push(key);
            }
        } catch (error) { /* 隐私模式 */ }
        return keys.sort();
    }

    /* 站点自己的存档前缀，不应该被当成游戏进度上传 */
    var SITE_KEYS = /^wza\.(cloudsave|wza-leon\.|reori\.|cs\.|profile-)/;

    function snapshot(prefix) {
        var data = {};
        storageKeys(prefix).forEach(function (key) {
            if (SITE_KEYS.test(key)) return;
            /* 问卷的「填写记忆」和其它辅助键不进云存档，只同步主草稿 */
            if (prefix === 'wza-profile-inquiry' && key !== 'wza-profile-inquiry-v2') return;
            data[key] = window.localStorage.getItem(key);
        });
        return data;
    }

    function lastHashKey(game) {
        return HASH_KEY + game;
    }

    function setGlobalLast(game, hash) {
        try {
            window.localStorage.setItem(lastHashKey(game), JSON.stringify({ hash: hash, at: Date.now() }));
        } catch (error) { /* ignore */ }
    }

    function paintCloudState(stateName) {
        var node = document.querySelector('.wza-cloud__btn');
        if (node) node.setAttribute('data-state', stateName || 'idle');
    }

    function hashOf(text) {
        var hash = 5381;
        for (var index = 0; index < text.length; index += 1) {
            hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0;
        }
        return (hash >>> 0).toString(36) + ':' + text.length.toString(36);
    }

    /* 真写一遍再读回来判断存储是否可持久化（比只看异常更可靠） */
    function canPersist() {
        try {
            var probe = '__wza_cs_probe__';
            window.localStorage.setItem(probe, '1');
            var ok = window.localStorage.getItem(probe) === '1';
            window.localStorage.removeItem(probe);
            return ok;
        } catch (error) {
            return false;
        }
    }

    function sizeText(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1024 / 1024).toFixed(2) + ' MB';
    }

    function Mount(options) {
        var game = options.game;
        var label = options.label || game;
        var prefix = options.prefix || '';
        var root = el('div', 'wza-cloud');
        var button = el('button', 'wza-cloud__btn');
        button.type = 'button';
        button.setAttribute('data-state', 'idle');
        button.innerHTML = '<span class="wza-cloud__dot" aria-hidden="true"></span><span>云存档</span>';
        root.appendChild(button);

        var panel = el('div', 'wza-cloud__panel');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', label + ' 云存档');
        root.appendChild(panel);
        document.body.appendChild(root);

        var state = { busy: false, timer: 0, lastHash: '', cloudAt: 0 };

        function saveStatePath() {
            /* 新版分享要求用户目录已存在才能写入，这里只保证目录，不碰文件 */
            var dir = GAME_ROOT + userId() + '/';
            if (window.ReoriDB && ReoriDB.mkdir) ReoriDB.mkdir(dir).catch(function () { /* ignore */ });
            return dir + game + '.json';
        }

        function localHash() {
            return hashOf(JSON.stringify(snapshot(prefix)));
        }

        function lastRecord() {
            try {
                return JSON.parse(window.localStorage.getItem(HASH_KEY + game) || 'null') || {};
            } catch (error) {
                return {};
            }
        }

        function setLast(hash) {
            try {
                window.localStorage.setItem(HASH_KEY + game, JSON.stringify({ hash: hash, at: Date.now() }));
            } catch (error) { /* ignore */ }
        }

        function autoEnabled() {
            try { return window.localStorage.getItem(AUTO_KEY + game) === '1'; } catch (error) { return false; }
        }

        function setAuto(value) {
            try { window.localStorage.setItem(AUTO_KEY + game, value ? '1' : '0'); } catch (error) { /* ignore */ }
        }

        function paint(stateName) {
            button.setAttribute('data-state', stateName || 'idle');
        }

        function closePanel() {
            panel.classList.remove('is-open');
        }

        function errorText(error) {
            if (!error) return '操作失败';
            if (error.status === 401) return '登录已过期，请重新登录';
            if (error.status === 403) return '没有权限读写这份存档';
            if (error.status === 404) return '云端还没有这份存档';
            return error.message || '网络请求失败';
        }

        function panelHtml() {
            panel.innerHTML = '';
            var head = el('div', 'wza-cloud__head');
            var title = el('h3', null, label + ' · 云存档');
            var close = el('button', 'wza-cloud__close');
            close.type = 'button';
            close.setAttribute('aria-label', '关闭');
            close.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';
            close.addEventListener('click', closePanel);
            head.appendChild(title);
            head.appendChild(close);
            panel.appendChild(head);

            var user = currentUser();
            if (!user) {
                var hint = el('p', 'wza-cloud__note', '登录后可以把进度存到云端，换设备也能接着玩。存档只存在你自己的目录里。');
                panel.appendChild(hint);
                if (ReoriDB.persistent && !ReoriDB.persistent()) {
                    panel.appendChild(el('p', 'wza-cloud__note wza-cloud__note--warn', '当前分享页运行在浏览器沙箱里，无法写入本地存储：登录状态只在本次页面有效，刷新后需要重新登录。'));
                }
                var form = el('form', 'wza-cloud__form');
                var userInput = el('input', 'wza-input');
                userInput.type = 'text';
                userInput.placeholder = '账号';
                userInput.autocomplete = 'username';
                userInput.required = true;
                var passInput = el('input', 'wza-input');
                passInput.type = 'password';
                passInput.placeholder = '密码';
                passInput.autocomplete = 'current-password';
                passInput.required = true;
                form.appendChild(userInput);
                form.appendChild(passInput);
                var row = el('div', 'wza-cloud__form-row');
                var login = el('button', 'wza-btn wza-btn--primary', '登录');
                login.type = 'submit';
                row.appendChild(login);
                form.appendChild(row);
                form.addEventListener('submit', function (event) {
                    event.preventDefault();
                    if (state.busy) return;
                    state.busy = true;
                    login.disabled = true;
                    ReoriDB.login(userInput.value.trim(), passInput.value).then(function () {
                        toast('登录成功');
                        notify('login');
                        state.busy = false;
                        refresh();
                        openPanel();
                    }).catch(function (error) {
                        state.busy = false;
                        toast(error.status === 401 ? '账号或密码不正确' : errorText(error), 'error');
                    }).then(function () {
                        login.disabled = false;
                    });
                });
                panel.appendChild(form);
                var note = el('p', 'wza-cloud__note', '还没有账号？可以直接在这里注册一个，存档只会写进你自己的 saves 目录。');
                panel.appendChild(note);

                var registerForm = el('form', 'wza-cloud__form');
                registerForm.hidden = true;
                var regUser = el('input', 'wza-input');
                regUser.type = 'text';
                regUser.placeholder = '注册账号（3-32 位）';
                regUser.autocomplete = 'username';
                regUser.required = true;
                var regPass = el('input', 'wza-input');
                regPass.type = 'password';
                regPass.placeholder = '设置密码（至少 8 位）';
                regPass.autocomplete = 'new-password';
                regPass.required = true;
                registerForm.appendChild(regUser);
                registerForm.appendChild(regPass);
                var regRow = el('div', 'wza-cloud__form-row');
                var regBtn = el('button', 'wza-btn wza-btn--sm', '注册并登录');
                regBtn.type = 'submit';
                regRow.appendChild(regBtn);
                registerForm.appendChild(regRow);
                panel.appendChild(registerForm);

                var toggle = el('button', 'wza-cloud__link', '注册新账号');
                toggle.type = 'button';
                toggle.addEventListener('click', function () {
                    registerForm.hidden = !registerForm.hidden;
                    toggle.textContent = registerForm.hidden ? '注册新账号' : '已有账号，去登录';
                });
                var toggleWrap = el('p', 'wza-cloud__note');
                toggleWrap.appendChild(toggle);
                panel.appendChild(toggleWrap);

                registerForm.addEventListener('submit', function (event) {
                    event.preventDefault();
                    if (state.busy) return;
                    state.busy = true;
                    regBtn.disabled = true;
                    ReoriDB.register(regUser.value.trim(), regPass.value).then(function (result) {
                        if (result && result.token) {
                            toast('注册成功，已自动登录');
                            notify('login');
                            state.busy = false;
                            refresh();
                            openPanel();
                            return;
                        }
                        return ReoriDB.login(regUser.value.trim(), regPass.value).then(function () {
                            toast('注册成功，已自动登录');
                            notify('login');
                            state.busy = false;
                            refresh();
                            openPanel();
                        });
                    }).catch(function (error) {
                        state.busy = false;
                        toast(errorText(error), 'error');
                    }).then(function () {
                        regBtn.disabled = false;
                    });
                });

                return;
            }

            var who = el('p', 'wza-cloud__status');
            who.textContent = '当前账号：' + (user.username || userId()) + (user.role === 'admin' ? '（管理员）' : '');
            panel.appendChild(who);

            var cloud = el('p', 'wza-cloud__status');
            cloud.id = 'cloudStatus-' + game;
            cloud.textContent = '云端存档：读取中…';
            panel.appendChild(cloud);

            var meta = el('p', 'wza-cloud__meta');
            meta.textContent = '本地存档 ' + sizeText(JSON.stringify(snapshot(prefix)).length) + ' · 路径 ' + saveStatePath();
            panel.appendChild(meta);

            var actions = el('div', 'wza-cloud__actions');
            var upload = el('button', 'wza-btn wza-btn--primary wza-btn--sm', '上传当前进度');
            upload.type = 'button';
            upload.addEventListener('click', function () { doUpload(upload, cloud); });
            var download = el('button', 'wza-btn wza-btn--sm', '下载云端存档');
            download.type = 'button';
            download.addEventListener('click', function () { doDownload(download); });
            actions.appendChild(upload);
            actions.appendChild(download);
            panel.appendChild(actions);

            var switchWrap = el('label', 'wza-cloud__switch');
            var checkbox = el('input');
            checkbox.type = 'checkbox';
            checkbox.checked = autoEnabled();
            checkbox.addEventListener('change', function () {
                setAuto(checkbox.checked);
                toast(checkbox.checked ? '已开启自动同步（每 30 秒）' : '已关闭自动同步');
            });
            switchWrap.appendChild(checkbox);
            switchWrap.appendChild(document.createTextNode('自动同步到云端'));
            panel.appendChild(switchWrap);

            var foot = el('div', 'wza-cloud__form-row');
            var logout = el('button', 'wza-btn wza-btn--ghost wza-btn--sm', '退出登录');
            logout.type = 'button';
            logout.addEventListener('click', function () {
                ReoriDB.logout().then(function () {
                    toast('已退出登录');
                    notify('logout');
                    refresh();
                    openPanel();
                });
            });
            foot.appendChild(logout);
            panel.appendChild(foot);

            loadCloudStatus(cloud);
        }

        function openPanel() {
            panelHtml();
            panel.classList.add('is-open');
        }

        var statusSeq = 0;
        function loadCloudStatus(node) {
            if (!userId()) return;
            var seq = ++statusSeq;
            ReoriDB.readJSON(saveStatePath(), null).then(function (data) {
                if (seq !== statusSeq) return;
                if (data && data.updatedAt) {
                    state.cloudAt = Number(data.updatedAt) || 0;
                    node.textContent = '云端存档：' + fmt(state.cloudAt) + ' · ' + sizeText(JSON.stringify(data.keys || {}).length);
                } else {
                    node.textContent = '云端存档：还没有上传过';
                }
            }).catch(function (error) {
                if (seq !== statusSeq) return;
                node.textContent = '云端存档：读取失败（' + errorText(error) + '）';
            });
        }

        function doUpload(buttonEl, statusEl) {
            if (state.busy) return;
            if (!userId()) { toast('请先登录', 'error'); return; }
            var keys = snapshot(prefix);
            if (!Object.keys(keys).length) {
                toast('本地还没有可上传的进度，先玩一局吧', 'error');
                return;
            }
            state.busy = true;
            buttonEl.disabled = true;
            var payload = { game: game, version: 1, updatedAt: Date.now(), keys: keys };
            ReoriDB.writeJSON(saveStatePath(), payload).then(function () {
                setLast(localHash());
                state.cloudAt = payload.updatedAt;
                paint('synced');
                toast('已上传到云端（' + sizeText(JSON.stringify(keys).length) + '）');
                if (statusEl) statusEl.textContent = '云端存档：' + fmt(state.cloudAt);
            }).catch(function (error) {
                paint('error');
                toast('上传失败：' + errorText(error), 'error');
            }).then(function () {
                state.busy = false;
                buttonEl.disabled = false;
            });
        }

        function doDownload(buttonEl) {
            if (state.busy) return;
            if (!userId()) { toast('请先登录', 'error'); return; }
            state.busy = true;
            buttonEl.disabled = true;
            ReoriDB.readJSON(saveStatePath(), null).then(function (data) {
                if (!data || !data.keys) throw new Error('云端还没有这份存档，先上传一次吧');
                var local = JSON.stringify(snapshot(prefix));
                var cloud = JSON.stringify(data.keys);
                if (local === cloud) {
                    toast('本地和云端已经一致，无需下载');
                    return null;
                }
                if (window.confirm('下载会覆盖本机当前进度，确定继续？（页面会重新加载）')) {
                    /* 沙箱分享页没有可持久化的存储：用 window.name 把待恢复数据带到下一次加载 */
                    if (!canPersist()) {
                        /* window.name 可能被 reori storage-shim 占用，避免覆盖 */
                        var nameNow = '';
                        try { nameNow = String(window.name || ''); } catch (error) { nameNow = ''; }
                        if (nameNow.indexOf('__reori_store_v1_') === 0) {
                            paint('error');
                            toast('当前页面没有可持久化的存储，刷新会丢失存档', 'error');
                            return null;
                        }
                        try { window.name = 'wza-cs:' + JSON.stringify(data.keys || {}); } catch (error) { /* ignore */ }
                        setLast(hashOf(cloud));
                        paint('synced');
                        toast('已恢复云端进度，正在重新加载…');
                        setTimeout(function () { window.location.reload(); }, 600);
                        return null;
                    }
                    /* 持久存储可用：把待恢复数据写进独立标记键，交给下一页面
                       的 js/cloud-restore.js 在游戏脚本之前写回存档键。
                       这样即使游戏在 beforeunload 保存旧进度，也覆盖不到它。 */
                    var marker = { game: game, at: Date.now(), keys: data.keys };
                    var markerOk = false;
                    try {
                        window.localStorage.setItem('wza.cs.restore', JSON.stringify(marker));
                        markerOk = window.localStorage.getItem('wza.cs.restore') !== null;
                    } catch (error) { markerOk = false; }
                    if (!markerOk) {
                        paint('error');
                        toast('本机存储不可写，下载失败（请尝试关闭无痕模式）', 'error');
                        return null;
                    }
                    setLast(hashOf(cloud));
                    paint('synced');
                    toast('已恢复云端进度，正在重新加载…');
                    notify('restored', { game: game, keys: Object.keys(data.keys || {}).length });
                    document.dispatchEvent(new CustomEvent('wza-cloud-restored', { detail: { game: game } }));
                    setTimeout(function () { window.location.reload(); }, 600);
                    return null;
                }
                return null;
            }).catch(function (error) {
                paint('error');
                toast((error && error.status ? '下载失败：' : '') + errorText(error), 'error');
            }).then(function () {
                state.busy = false;
                buttonEl.disabled = false;
            });
        }

        function autoSync() {
            if (!autoEnabled() || !userId() || state.busy) return;
            var hash = localHash();
            var record = lastRecord();
            if (hash === record.hash) return;
            var keys = snapshot(prefix);
            if (!Object.keys(keys).length) return;
            state.busy = true;
            ReoriDB.writeJSON(saveStatePath(), { game: game, version: 1, updatedAt: Date.now(), keys: keys }).then(function () {
                setLast(hash);
                paint('synced');
            }).catch(function () {
                paint('error');
            }).then(function () {
                state.busy = false;
            });
        }

        function refresh() {
            var hash = localHash();
            var record = lastRecord();
            if (!userId()) {
                paint('idle');
            } else if (record.hash && record.hash !== hash) {
                paint('dirty');
            } else if (record.hash) {
                paint('synced');
            } else {
                paint('idle');
            }
            if (panel.classList.contains('is-open') && userId()) panelHtml();
        }

        button.addEventListener('click', function () {
            if (panel.classList.contains('is-open')) closePanel();
            else openPanel();
        });

        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') autoSync();
        });
        window.addEventListener('pagehide', autoSync);

        state.timer = window.setInterval(function () {
            autoSync();
            refresh();
        }, POLL_MS);

        paint(userId() ? (lastRecord().hash ? 'synced' : 'idle') : 'idle');
        return { refresh: refresh, open: openPanel };
    }

    function autoMount() {
        var body = document.body;
        if (!body) return null;
        var game = body.getAttribute('data-cloud-game');
        if (!game || mounted[game]) return null;
        if (window.location.protocol === 'file:') return null;
        if (!window.ReoriDB) return null;
        mounted[game] = Mount({
            game: game,
            label: body.getAttribute('data-cloud-label') || game,
            prefix: body.getAttribute('data-cloud-prefix') || ''
        });
        return mounted[game];
    }

    window.CloudSave = {
        mount: Mount,
        autoMount: autoMount,
        /* 立即上传当前快照（供页面「保存到云端」按钮使用） */
        uploadNow: function (game, prefix) {
            var targetGame = game || (document.body && document.body.getAttribute('data-cloud-game')) || '';
            var realPrefix = prefix;
            if (realPrefix === undefined) {
                realPrefix = (document.body && document.body.getAttribute('data-cloud-prefix')) || '';
            }
            if (!window.ReoriDB || !userId()) {
                return Promise.reject(new Error('请先在右下角「云存档」面板登录 Reori 账号'));
            }
            var keys = snapshot(realPrefix);
            if (!Object.keys(keys).length) {
                return Promise.reject(new Error('本机还没有可上传的内容，先填写或玩一局吧'));
            }
            var dir = GAME_ROOT + userId() + '/';
            var path = dir + targetGame + '.json';
            var ensureDir = ReoriDB.mkdir ? ReoriDB.mkdir(dir) : Promise.resolve();
            var payload = { game: targetGame, version: 1, updatedAt: Date.now(), keys: keys };
            function write() {
                return ReoriDB.writeJSON(path, payload);
            }
            /* 目录可能被清理过：先建目录，遇到父目录缺失时重试一次 */
            return ensureDir.catch(function () { /* ignore */ }).then(write).catch(function (error) {
                var code = error && (error.code || '');
                var status = error && error.status;
                if (status === 403 || status === 409 || code === 'not_found' || code === 'missing_parent') {
                    return ReoriDB.mkdir(dir).then(write);
                }
                throw error;
            }).then(function () {
                setGlobalLast(targetGame, hashOf(JSON.stringify(keys)));
                paintCloudState('synced');
                return { path: path, keys: Object.keys(keys).length };
            });
        },
        /* 当前是否已登录 Reori 账号 */
        currentUser: currentUser,
        /* 供调试/测试使用：返回某个游戏当前的本地快照 */
        snapshot: function (game, prefix) {
            var target = game || (document.body && document.body.getAttribute('data-cloud-game')) || '';
            var realPrefix = prefix;
            if (realPrefix === undefined) {
                realPrefix = (document.body && document.body.getAttribute('data-cloud-prefix')) || '';
            }
            return { game: target, prefix: realPrefix, keys: snapshot(realPrefix) };
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', autoMount);
    } else {
        autoMount();
    }
})();
