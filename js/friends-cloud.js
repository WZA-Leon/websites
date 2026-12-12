// 友链页读取 Reori 分享数据库里的 profiles/*.json
(function () {
    'use strict';

    const state = {
        share: '',
        entries: [],
        loading: false,
        modal: null
    };

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null && text !== '') node.textContent = String(text);
        return node;
    }

    function safeUrl(value) {
        const text = String(value == null ? '' : value).trim();
        if (!text) return '';
        if (/^https?:\/\//i.test(text) || /^data:image\//i.test(text)) return text;
        return '';
    }

    function lines(value) {
        return String(value == null ? '' : value)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
    }

    function asArray(value) {
        if (!Array.isArray(value)) return [];
        return value.map((item) => String(item == null ? '' : item).trim()).filter(Boolean);
    }

    function appendTextBlock(parent, heading, value) {
        const items = lines(value);
        if (!items.length) return;
        parent.appendChild(element('h3', '', heading));
        const paragraph = element('p');
        paragraph.textContent = items.join('\n');
        parent.appendChild(paragraph);
    }

    function appendListBlock(parent, heading, items) {
        const list = asArray(items);
        if (!list.length) return;
        parent.appendChild(element('h3', '', heading));
        const ul = element('ul');
        list.forEach((item) => ul.appendChild(element('li', '', item)));
        parent.appendChild(ul);
    }

    function contactText(contacts) {
        if (!contacts || typeof contacts !== 'object') return [];
        const rows = [];
        [
            ['微信', contacts.wechat],
            ['QQ', contacts.qq],
            ['电话', contacts.phone],
            ['邮箱', contacts.email],
            ['GitHub', contacts.github],
            ['Facebook', contacts.facebook]
        ].forEach(([label, value]) => {
            if (value) rows.push(`${label}：${value}`);
        });
        if (Array.isArray(contacts.others)) {
            contacts.others.forEach((item) => {
                if (typeof item === 'string') {
                    if (item.trim()) rows.push(item.trim());
                } else if (item && typeof item === 'object') {
                    const platform = String(item.platform || '').trim();
                    const account = String(item.account || '').trim();
                    if (account) rows.push(platform ? `${platform}：${account}` : account);
                }
            });
        }
        return rows;
    }

    async function loadCloud(force) {
        if (!window.FriendCloud) return;
        const input = document.getElementById('friendCloudShare');
        const button = document.getElementById('friendCloudLoad');
        const status = document.getElementById('friendCloudStatus');
        const grid = document.getElementById('friendCloudGrid');
        const empty = document.getElementById('friendCloudEmpty');
        if (!input || !grid) return;

        const code = window.FriendCloud.setShare(input.value || state.share);
        input.value = code;
        state.share = code;

        if (!code) {
            if (status) status.textContent = '还没有填写 Reori 分享码。请填写分享码后读取云存档。';
            grid.replaceChildren();
            if (empty) empty.hidden = false;
            return;
        }

        if (state.loading) return;
        state.loading = true;
        if (button) {
            button.disabled = true;
            button.textContent = '读取中…';
        }
        if (status) {
            status.textContent = '正在读取云存档…';
            status.className = 'friend-cloud-status';
        }
        if (empty) empty.hidden = true;

        try {
            const authToken = window.FriendCloud.getToken();
            const listing = await window.FriendCloud.list(code, window.FriendCloud.PROFILE_DIR, authToken);
            const entries = (listing.entries || [])
                .filter((entry) => entry && entry.type === 'file' && /\.json$/i.test(entry.name || ''))
                .sort((a, b) => Number(b.mtime || 0) - Number(a.mtime || 0))
                .slice(0, 12);

            if (!entries.length) {
                grid.replaceChildren();
                if (empty) {
                    empty.hidden = false;
                    empty.textContent = '已经连接，但 profiles/ 里还没有 JSON 存档。先从问卷页上传一份吧。';
                }
                if (status) {
                    status.textContent = '已连接分享数据库，但没有找到存档。';
                    status.className = 'friend-cloud-status is-ok';
                }
                return;
            }

            const loaded = await Promise.all(entries.map(async (entry) => {
                try {
                    const payload = await window.FriendCloud.readJSON(code, entry.path, authToken);
                    const parsed = window.FriendCloud.profileFromPayload(payload);
                    return parsed ? Object.assign({ entry, path: entry.path }, parsed) : null;
                } catch (error) {
                    return null;
                }
            }));

            state.entries = loaded.filter(Boolean);
            renderCards(state.entries);
            if (status) {
                status.textContent = `已读取 ${state.entries.length} 份云存档。`;
                status.className = 'friend-cloud-status is-ok';
            }
        } catch (error) {
            grid.replaceChildren();
            if (empty) empty.hidden = false;
            if (status) {
                status.textContent = error.message || '读取云存档失败。';
                status.className = 'friend-cloud-status is-error';
            }
        } finally {
            state.loading = false;
            if (button) {
                button.disabled = false;
                button.textContent = force ? '重新读取' : '读取云存档';
            }
        }
    }

    function renderCards(entries) {
        const grid = document.getElementById('friendCloudGrid');
        const empty = document.getElementById('friendCloudEmpty');
        if (!grid) return;
        grid.replaceChildren();
        if (empty) empty.hidden = entries.length > 0;

        entries.forEach((item) => {
            const profile = item.profile;
            const card = element('article', 'friend-cloud-card');
            const head = element('div', 'friend-cloud-card-head');
            const avatar = element('img', 'friend-cloud-avatar');
            avatar.alt = `${profile.name || '好友'}的头像`;
            avatar.loading = 'lazy';
            avatar.decoding = 'async';
            const avatarUrl = safeUrl(profile.avatar);
            if (avatarUrl) avatar.src = avatarUrl;
            else avatar.src = 'images/friends/origin.png';

            const identity = element('div', 'friend-cloud-identity');
            identity.appendChild(element('h3', '', profile.name || '未命名'));
            identity.appendChild(element('p', '', [profile.alias, profile.city, profile.identity].filter(Boolean).join(' · ') || '云端档案'));
            head.append(avatar, identity);

            const body = element('p', 'friend-cloud-body');
            body.textContent = lines(profile.about).slice(0, 2).join(' ') || '这份档案还没有填写简介。';

            const tags = element('ul', 'friend-cloud-tags');
            const tagValues = [...asArray(profile.personality), ...asArray(profile.skills), ...asArray(profile.hobbies)].slice(0, 6);
            tagValues.forEach((tag) => tags.appendChild(element('li', '', tag)));

            const actions = element('div', 'friend-cloud-card-actions');
            actions.appendChild(element('span', 'friend-cloud-domain', item.entry.mtime_text || '云存档'));
            const open = element('button', 'friend-cloud-open', '查看档案');
            open.type = 'button';
            open.addEventListener('click', () => openProfile(item));
            actions.appendChild(open);

            card.append(head, body, tags, actions);
            grid.appendChild(card);
        });
    }

    async function uploadSelectedFile() {
        const input = document.getElementById('friendCloudFile');
        const shareInput = document.getElementById('friendCloudShare');
        const tokenInput = document.getElementById('friendCloudToken');
        const button = document.getElementById('friendCloudUpload');
        const status = document.getElementById('friendCloudStatus');
        if (!input || !window.FriendCloud) return;

        const file = input.files && input.files[0];
        if (!file) {
            if (status) {
                status.textContent = '请先选择一个 JSON 文件。';
                status.className = 'friend-cloud-status is-error';
            }
            return;
        }

        const code = window.FriendCloud.setShare(shareInput ? shareInput.value : state.share);
        const token = tokenInput ? window.FriendCloud.setToken(tokenInput.value) : window.FriendCloud.getToken();
        if (!code) {
            if (status) {
                status.textContent = '请先填写 Reori 分享码。';
                status.className = 'friend-cloud-status is-error';
            }
            return;
        }

        if (button) {
            button.disabled = true;
            button.textContent = '上传中…';
        }
        if (status) {
            status.textContent = '正在读取 JSON 并上传…';
            status.className = 'friend-cloud-status';
        }

        try {
            const text = await file.text();
            const payload = JSON.parse(text);
            const parsed = window.FriendCloud.profileFromPayload(payload);
            if (!parsed) throw new Error('这份 JSON 不是有效的主页档案，缺少 profile.name');
            const path = window.FriendCloud.fileName(payload);
            await window.FriendCloud.writeJSON(code, path, payload, token);
            input.value = '';
            if (status) {
                status.textContent = `已上传到 ${path}，正在刷新列表…`;
                status.className = 'friend-cloud-status is-ok';
            }
            state.share = code;
            await loadCloud(true);
        } catch (error) {
            if (status) {
                const message = error && error.message ? error.message : '上传失败';
                status.textContent = error && error.name === 'SyntaxError'
                    ? 'JSON 解析失败，请确认文件是问卷导出的 JSON。'
                    : message;
                status.className = 'friend-cloud-status is-error';
            }
        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = '上传到云存档';
            }
        }
    }

    function buildDetail(profile) {
        const body = element('div', 'friend-cloud-modal-body');
        appendTextBlock(body, '关于我', profile.about);
        appendTextBlock(body, '成就与里程碑', profile.achievements);
        appendTextBlock(body, '最近在干嘛', profile.recent);
        appendTextBlock(body, '想对别人说的话', profile.message);
        appendTextBlock(body, '想吐槽的', profile.rant);
        appendTextBlock(body, '格言', profile.quote);

        const likes = profile.likes || {};
        const dislikes = profile.dislikes || {};
        const likeRows = [
            ['音乐', likes.music], ['影视 / 动漫', likes.screen],
            ['食物', likes.food], ['人 / 角色', likes.people]
        ].filter(([, value]) => value).map(([label, value]) => `${label}：${value}`);
        const dislikeRows = [
            ['音乐', dislikes.music], ['影视 / 动漫', dislikes.screen],
            ['食物', dislikes.food], ['人 / 类型', dislikes.people]
        ].filter(([, value]) => value).map(([label, value]) => `${label}：${value}`);
        appendListBlock(body, '喜欢', likeRows);
        appendListBlock(body, '不喜欢', dislikeRows);

        const timeline = Array.isArray(profile.timeline) ? profile.timeline : [];
        if (timeline.length) {
            body.appendChild(element('h3', '', '时间线'));
            const ul = element('ul');
            timeline.forEach((item) => {
                const time = item && item.time ? `${item.time} · ` : '';
                ul.appendChild(element('li', '', `${time}${item && (item.event || item.title) ? (item.event || item.title) : ''}`));
            });
            body.appendChild(ul);
        }

        const projects = Array.isArray(profile.projects) ? profile.projects : [];
        if (projects.length) {
            body.appendChild(element('h3', '', '项目作品'));
            const ul = element('ul');
            projects.forEach((project) => {
                const li = element('li');
                li.appendChild(document.createTextNode(project.name || '未命名项目'));
                if (project.description) li.appendChild(document.createTextNode(`：${project.description}`));
                const link = safeUrl(project.link);
                if (link) {
                    li.appendChild(document.createTextNode(' '));
                    const a = element('a', '', '打开链接');
                    a.href = link;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    li.appendChild(a);
                }
                ul.appendChild(li);
            });
            body.appendChild(ul);
        }

        const contacts = contactText(profile.contacts);
        if (contacts.length) {
            body.appendChild(element('h3', '', '联系方式'));
            const ul = element('ul');
            contacts.forEach((row) => ul.appendChild(element('li', '', row)));
            body.appendChild(ul);
        }

        const meta = element('div', 'friend-cloud-modal-meta');
        [profile.gender, profile.birthDate, profile.zodiac, profile.school, profile.height, profile.website]
            .filter(Boolean)
            .forEach((value) => meta.appendChild(element('span', '', value)));
        if (meta.childElementCount) body.appendChild(meta);
        return body;
    }

    function openProfile(item) {
        const profile = item.profile;
        closeModal();

        const modal = element('div', 'friend-cloud-modal');
        const card = element('div', 'friend-cloud-modal-card');
        const top = element('div', 'friend-cloud-modal-top');
        const profileBox = element('div', 'friend-cloud-modal-profile');
        const avatar = element('img');
        avatar.alt = `${profile.name || '好友'}的头像`;
        const avatarUrl = safeUrl(profile.avatar);
        avatar.src = avatarUrl || 'images/friends/origin.png';
        const title = element('div');
        title.appendChild(element('h2', '', profile.name || '未命名'));
        title.appendChild(element('p', '', [profile.alias, profile.city, profile.identity].filter(Boolean).join(' · ') || '云存档档案'));
        profileBox.append(avatar, title);

        const close = element('button', 'friend-cloud-modal-close', '×');
        close.type = 'button';
        close.setAttribute('aria-label', '关闭');
        close.addEventListener('click', closeModal);
        top.append(profileBox, close);

        card.append(top, buildDetail(profile));
        modal.appendChild(card);
        document.body.appendChild(modal);
        state.modal = modal;
        document.body.classList.add('friend-cloud-modal-open');
        const focusTarget = card.querySelector('button');
        if (focusTarget) focusTarget.focus();

        modal.addEventListener('click', (event) => {
            if (event.target === modal) closeModal();
        });
    }

    function closeModal() {
        if (state.modal) {
            state.modal.remove();
            state.modal = null;
        }
        document.body.classList.remove('friend-cloud-modal-open');
    }

    function init() {
        const panel = document.getElementById('friendCloudPanel');
        if (!panel || !window.FriendCloud) return;

        const input = document.getElementById('friendCloudShare');
        const load = document.getElementById('friendCloudLoad');
        const upload = document.getElementById('friendCloudUpload');
        const tokenInput = document.getElementById('friendCloudToken');
        const params = new URLSearchParams(location.search);
        const urlShare = params.get('share');
        if (urlShare) window.FriendCloud.setShare(urlShare);

        if (input) input.value = window.FriendCloud.getShare();
        state.share = window.FriendCloud.getShare();

        if (load) {
            load.addEventListener('click', () => {
                if (tokenInput) window.FriendCloud.setToken(tokenInput.value);
                loadCloud(true);
            });
        }
        if (upload) {
            upload.addEventListener('click', uploadSelectedFile);
        }
        if (tokenInput) {
            tokenInput.value = window.FriendCloud.getToken();
            tokenInput.addEventListener('change', () => window.FriendCloud.setToken(tokenInput.value));
        }
        if (input) {
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    loadCloud(true);
                }
            });
        }
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeModal();
        });

        if (state.share) loadCloud(false);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();