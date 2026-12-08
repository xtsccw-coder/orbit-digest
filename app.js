(() => {
  'use strict';

  const STORAGE_THEME = 'orbit_digest_theme_v1';
  const STORAGE_FONT = 'orbit_digest_font_v1';
  const STORAGE_BOOKMARKS = 'orbit_digest_bookmarks_v1';

  const state = {
    data: null,
    route: { view: 'home', id: '' },
    archiveRegion: '全部',
    archiveTier: 'all', // all | major | tracking | ai
    archiveQuery: '',
    bioTag: '全部',
    bioSubtopic: 'all',
    bioJournal: '全部',
    bioQuery: '',
    workshopCat: '全部',
    specialTag: '全部',
    searchScope: 'all',
    bookmarks: [],
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(url) {
    const s = String(url ?? '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function renderInlineMd(text) {
    let html = escapeHtml(text || '');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    return html;
  }

  function evidenceBadgeClass(status) {
    const s = String(status || '');
    if (s.includes('多源') || s.includes('原始')) return 'badge-emerald';
    if (s.includes('争议')) return 'badge-crimson';
    if (s.includes('单一')) return 'badge-amber';
    return 'badge-neutral';
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  async function copyShareUrl(hashPath, label) {
    const base = window.location.href.split('#')[0];
    const url = `${base}#${hashPath}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`已复制「${label}」直达链接`);
    } catch {
      showToast('复制失败，请直接从地址栏复制链接');
    }
  }

  /* ==================== 主题、字号、收藏持久化 ==================== */
  function loadPreferences() {
    const savedTheme = localStorage.getItem(STORAGE_THEME);
    const theme = savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(theme, false);

    const savedFont = localStorage.getItem(STORAGE_FONT) || 'md';
    applyFont(savedFont, false);

    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_BOOKMARKS) || '[]');
      state.bookmarks = Array.isArray(raw) ? raw : [];
    } catch {
      state.bookmarks = [];
    }
    updateBookmarkBadge();
  }

  function applyTheme(theme, persist = true) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    const icon = $('#themeIcon');
    if (icon) icon.textContent = next === 'dark' ? '☀️' : '🌙';
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'dark' ? '#0f1217' : '#f7f4ee');
    if (persist) localStorage.setItem(STORAGE_THEME, next);
  }

  function applyFont(size, persist = true) {
    const next = ['md', 'lg', 'xl'].includes(size) ? size : 'md';
    document.documentElement.setAttribute('data-font', next);
    $$('.font-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.fontSize === next);
    });
    if (persist) localStorage.setItem(STORAGE_FONT, next);
  }

  function isBookmarked(key) {
    return state.bookmarks.some(b => b.key === key);
  }

  function toggleBookmark(item) {
    const idx = state.bookmarks.findIndex(b => b.key === item.key);
    if (idx >= 0) {
      state.bookmarks.splice(idx, 1);
      showToast('已移出收藏夹');
    } else {
      state.bookmarks.unshift({ ...item, savedAt: new Date().toISOString() });
      showToast('已加入稍后阅读收藏夹');
    }
    localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify(state.bookmarks));
    updateBookmarkBadge();
    return idx < 0;
  }

  function updateBookmarkBadge() {
    const badge = $('#bookmarkCountBadge');
    if (!badge) return;
    if (state.bookmarks.length > 0) {
      badge.textContent = String(state.bookmarks.length);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  /* ==================== 数据加载与全库扁平索引 ==================== */
  async function loadData() {
    if (window.location.protocol.startsWith('http')) {
      try {
        const res = await fetch(`./data/digest.json?v=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) return await res.json();
      } catch {
        // fallback below
      }
    }
    if (window.__ORBIT_DIGEST_DATA__) return window.__ORBIT_DIGEST_DATA__;
    throw new Error('未能加载站点数据包');
  }

  let flatGlobalEventsCache = null;
  function getAllGlobalEvents() {
    if (flatGlobalEventsCache) return flatGlobalEventsCache;
    const editions = state.data?.radar_editions || [];
    const list = [];

    editions.forEach(ed => {
      const push = (tier, tierLabel, ev) => {
        const regions = String(ev.region || '')
          .split(/[\/｜|、]/)
          .map(s => s.trim())
          .filter(Boolean);
        list.push({
          editionSlug: ed.slug,
          editionDate: ed.date,
          tier,
          tierLabel,
          title: ev.title || '',
          regionStr: ev.region || '',
          regions,
          date: ev.date || ed.date,
          evidence: ev.evidence || '',
          summary: ev.core_facts || ev.summary || ev.whats_new || (ev.updates || []).join(' ') || '',
          judgement: ev.judgement || ev.impact || '',
          updates: ev.updates || [],
          sources: ev.sources || [],
          is_ai: Boolean(ev.is_ai),
        });
      };
      (ed.A || []).forEach(ev => push('major', '头版重点', ev));
      (ed.tracking || []).forEach(ev => push('tracking', '追踪更正', ev));
      (ed.B || []).forEach(ev => push('world', '世界短讯', ev));
      (ed.C || []).forEach(ev => push('ai', 'AI与科技', ev));
    });

    flatGlobalEventsCache = list;
    return list;
  }

  /* ==================== 路由解析 ==================== */
  function parseHash() {
    const raw = (window.location.hash || '#home').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean);
    const first = parts[0] || 'home';
    // 向后兼容旧路由 #radar/<slug>，统一归入全球大事件主刊
    const view = first === 'radar'
      ? 'home'
      : ['home', 'archive', 'bio', 'special', 'workshop'].includes(first)
        ? first
        : 'home';
    const id = decodeURIComponent(parts.slice(1).join('/') || '');
    return { view, id };
  }

  function navigate(hashPath) {
    window.location.hash = `#${hashPath}`;
  }

  function updateHeaderNav() {
    const d = state.data;
    if (!d) return;
    $('#siteTitle').textContent = d.site?.title || '极轨速览';
    $('#siteEn').textContent = d.site?.en || 'ORBIT DIGEST';
    $('#siteTagline').textContent = d.site?.tagline || '';
    $('#navCountRadar').textContent = `${d.counts?.radar_editions || 0}期`;
    const evEl = $('#navCountEvents');
    if (evEl) evEl.textContent = String(d.counts?.radar_events || 0);
    const bioEl = $('#navCountBio');
    if (bioEl) bioEl.textContent = String(d.counts?.bio_papers || 0);
    $('#navCountSpecial').textContent = String(d.counts?.specials || 0);
    $('#navCountWorkshop').textContent = String(d.counts?.workshop || 0);
    $('#headerMeta').textContent = `最新期 ${d.latest_date || '—'} · 更新于 ${d.built_display || ''}`;
    $('#footerMeta').textContent = `更新于 ${d.built_display || '—'} · 全球早报 ${d.counts?.radar_editions || 0} 期（${d.counts?.radar_events || 0} 条）· 生物期刊 ${d.counts?.bio_papers || 0} 篇 · 专题 ${d.counts?.specials || 0} 篇 · 副刊 ${d.counts?.workshop || 0} 篇`;

    $$('.channel-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.tab === state.route.view);
    });
  }

  /* ==================== 公共渲染片段 ==================== */
  function renderSourcesRow(sources) {
    if (!Array.isArray(sources) || !sources.length) return '';
    const links = sources
      .map(s => {
        const href = safeHref(s.url);
        if (!href) return '';
        return `<a class="source-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">↗ ${escapeHtml(s.label || href)}</a>`;
      })
      .filter(Boolean)
      .join('');
    if (!links) return '';
    return `<div class="sources-row"><span class="sources-label">原始出处</span>${links}</div>`;
  }

  function renderWorkshopCard(article) {
    const coverHtml = article.cover
      ? `<img src="${escapeHtml(article.cover)}" alt="${escapeHtml(article.title)}" loading="lazy" />`
      : `<div class="card-cover-placeholder">${escapeHtml(article.title)}</div>`;
    return `
      <article class="article-card" data-open-workshop="${escapeHtml(article.id)}">
        <div class="card-cover-wrap">
          ${coverHtml}
          <span class="card-cover-tag">${escapeHtml(article.category)}</span>
        </div>
        <div class="card-body">
          <h3 class="card-title">${escapeHtml(article.title)}</h3>
          <p class="card-lead">${escapeHtml(article.lead)}</p>
          <div class="card-foot">
            <span>${escapeHtml(article.date)}</span>
            <span>约 ${article.read_minutes || 2} 分钟${article.image_count > 1 ? ` · ${article.image_count} 图` : ''}</span>
          </div>
        </div>
      </article>
    `;
  }

  /* ==================== 视图 1（默认首页）：全球大事件主刊 ==================== */
  function renderGlobalMain(targetSlug) {
    const editions = state.data.radar_editions || [];
    if (!editions.length) return '<div class="empty-hint">暂无全球大事件早报</div>';

    const ed = editions.find(e => e.slug === targetSlug || e.id === targetSlug) || editions[0];
    const isLatest = ed.slug === editions[0].slug;
    document.title = isLatest
      ? `${state.data.site?.title || '极轨速览'} · 全球大事件（${ed.date}）`
      : `${ed.title} · ${state.data.site?.title || '极轨速览'}`;

    const bmKey = `radar:${ed.slug}`;
    const bookmarked = isBookmarked(bmKey);

    const pills = editions.map((e, idx) => `
      <button type="button" class="chip ${e.slug === ed.slug ? 'active' : ''}" data-open-radar="${escapeHtml(e.slug)}">
        ${idx === 0 ? '最新 · ' : ''}${escapeHtml(e.date)}
      </button>
    `).join('');

    // 头版核心大事件（A 节，第 1 条做成重磅头版大卡）
    const secA = ed.A || [];
    const secAHtml = secA.length ? `
      <section class="radar-section" id="sec-a">
        <h2 class="radar-section-title">🌍 全球核心大事件 <span class="badge badge-crimson">本期 ${secA.length} 件大事</span></h2>
        <div class="event-list">
          ${secA.map((item, idx) => `
            <article class="${idx === 0 ? 'lead-story-card' : 'event-card'}">
              <div class="event-badges">
                <span class="badge badge-crimson">${idx === 0 ? '头版头条' : `核心大事件 0${idx + 1}`}</span>
                ${item.region ? `<span class="badge badge-neutral">${escapeHtml(item.region)}</span>` : ''}
                ${item.date ? `<span class="badge badge-neutral">${escapeHtml(item.date)}</span>` : ''}
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(item.title)}</h3>
              <p class="event-text" style="margin-top:12px;">${renderInlineMd(item.core_facts)}</p>
              ${item.judgement ? `<div class="event-judgement"><strong>价值与格局判断：</strong>${renderInlineMd(item.judgement)}</div>` : ''}
              ${renderSourcesRow(item.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    // 持续追踪与局势更新（Tracking）
    const trackingHtml = (ed.tracking || []).length ? `
      <section class="radar-section" id="sec-tracking">
        <h2 class="radar-section-title">🔄 持续追踪与局势更新 <span class="badge badge-amber">${ed.tracking.length}</span></h2>
        <div class="event-list">
          ${ed.tracking.map(t => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-amber">跨期追踪</span>
                ${t.region ? `<span class="badge badge-neutral">${escapeHtml(t.region)}</span>` : ''}
                ${t.evidence ? `<span class="badge ${evidenceBadgeClass(t.evidence)}">${escapeHtml(t.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(t.title)}</h3>
              <ul class="event-updates" style="margin-top:12px;">
                ${(t.updates || []).map(u => `<li>${renderInlineMd(u)}</li>`).join('')}
              </ul>
              ${renderSourcesRow(t.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    // 重大议题深度观察（D 节提前呈现，增强全球大事件纵深感）
    const secDHtml = (ed.D || []).length ? `
      <section class="radar-section" id="sec-d">
        <h2 class="radar-section-title">🔎 重大议题深度观察 <span class="badge badge-violet">${ed.D.length}</span></h2>
        <div class="event-list">
          ${ed.D.map(item => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-violet">深度脉络 0${escapeHtml(item.index)}</span>
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(item.title)}</h3>
              <div class="detail-kv-grid" style="margin-top:12px;">
                ${item.background ? `<div class="detail-kv"><span class="detail-kv-label">背景脉络</span>${renderInlineMd(item.background)}</div>` : ''}
                ${item.known_facts ? `<div class="detail-kv"><span class="detail-kv-label">已核实事实</span>${renderInlineMd(item.known_facts)}</div>` : ''}
                ${item.disputes ? `<div class="detail-kv"><span class="detail-kv-label">争议与不确定性</span>${renderInlineMd(item.disputes)}</div>` : ''}
                ${item.watch_next ? `<div class="detail-kv"><span class="detail-kv-label">后续看点</span>${renderInlineMd(item.watch_next)}</div>` : ''}
              </div>
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    // 世界边角料（全球各洲精选短讯）
    const secBHtml = (ed.B || []).length ? `
      <section class="radar-section" id="sec-b">
        <h2 class="radar-section-title">🧭 世界各洲精选短讯 <span class="badge badge-neutral">${ed.B.length}</span></h2>
        <div class="b-grid">
          ${ed.B.map(item => `
            <article class="event-card">
              <div class="event-badges">
                ${item.region ? `<span class="badge badge-neutral">${escapeHtml(item.region)}</span>` : ''}
                ${item.date ? `<span class="badge badge-neutral">${escapeHtml(item.date)}</span>` : ''}
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title" style="font-size:16.5px;">${escapeHtml(item.title)}</h3>
              <p class="event-text" style="margin-top:10px;font-size:14.5px;">${renderInlineMd(item.summary)}</p>
              ${renderSourcesRow(item.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    // 科技与 AI 雷达
    const secCHtml = (ed.C || []).length ? `
      <section class="radar-section" id="sec-c">
        <h2 class="radar-section-title">⚡ 科技与 AI 前沿动向 <span class="badge badge-accent">${ed.C.length}</span></h2>
        <div class="event-list">
          ${ed.C.map(item => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-accent">科技 ${escapeHtml(item.index)}</span>
                ${item.region ? `<span class="badge badge-neutral">${escapeHtml(item.region)}</span>` : ''}
                ${item.evidence ? `<span class="badge ${evidenceBadgeClass(item.evidence)}">${escapeHtml(item.evidence)}</span>` : ''}
                ${item.heat ? `<span class="badge badge-amber">${escapeHtml(item.heat)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(item.title)}</h3>
              <div class="detail-kv-grid" style="margin-top:12px;">
                ${item.whats_new ? `<div class="detail-kv"><span class="detail-kv-label">新在哪里</span>${renderInlineMd(item.whats_new)}</div>` : ''}
                ${item.impact ? `<div class="detail-kv"><span class="detail-kv-label">潜在影响</span>${renderInlineMd(item.impact)}</div>` : ''}
                ${item.limits ? `<div class="detail-kv"><span class="detail-kv-label">局限与核查深度</span>${renderInlineMd(item.limits)}</div>` : ''}
              </div>
              ${renderSourcesRow(item.sources)}
            </article>
          `).join('')}
        </div>
      </section>
    ` : '';

    // 底部克制延伸副刊（前沿专题 1 篇 + 工坊热读 3 条紧凑列表）
    const latestSp = (state.data.specials || [])[0];
    const recentWorkshops = (state.data.workshop || []).slice(0, 3);
    const supplementHtml = (latestSp || recentWorkshops.length) ? `
      <section class="supplement-section">
        <div class="supplement-header">
          <h2>延伸阅读 · 生物医学、前沿专题与热点副刊</h2>
          <div style="display:flex;gap:12px;font-size:13px;flex-wrap:wrap;">
            <a href="#bio">🧬 生物医学期刊 (${state.data.counts?.bio_papers || 0}篇) →</a>
            <a href="#archive">🗺️ 地区全库 (${state.data.counts?.radar_events || 0}) →</a>
            <a href="#workshop">热点副刊 (${(state.data.workshop || []).length}) →</a>
          </div>
        </div>
        <div class="supplement-grid">
          ${latestSp ? `
            <div class="special-spotlight" style="display:flex;flex-direction:column;justify-content:space-between;">
              <div>
                <div class="hero-kicker">
                  <span class="badge badge-accent">${escapeHtml(latestSp.module_name)} · 专题深读</span>
                  <span style="font-size:12px;color:var(--text-muted);">${escapeHtml(latestSp.date)}</span>
                </div>
                <h3>${escapeHtml(latestSp.title)}</h3>
                <p>${escapeHtml(latestSp.executive_summary || latestSp.focus_summary)}</p>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <span style="font-size:12.5px;color:var(--text-muted);">${(latestSp.highlights || []).length} 条深度拆解</span>
                <a class="btn btn-sm btn-primary" href="#special/${encodeURIComponent(latestSp.id)}">阅读完整专题 →</a>
              </div>
            </div>
          ` : ''}
          <div class="supplement-list">
            ${recentWorkshops.map(w => `
              <article class="supplement-row" data-open-workshop="${escapeHtml(w.id)}">
                ${w.cover
                  ? `<img class="supplement-thumb" src="${escapeHtml(w.cover)}" alt="${escapeHtml(w.title)}" loading="lazy" />`
                  : `<div class="supplement-thumb card-cover-placeholder" style="font-size:11px;padding:6px;">${escapeHtml(w.category)}</div>`}
                <div style="min-width:0;">
                  <div class="supplement-row-title">${escapeHtml(w.title)}</div>
                  <div class="supplement-row-meta">
                    <span class="badge badge-neutral" style="padding:1px 7px;font-size:11px;">${escapeHtml(w.category)}</span>
                    <span>${escapeHtml(w.date)} · 约 ${w.read_minutes} 分钟</span>
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        </div>
      </section>
    ` : '';

    return `
      <div class="edition-toolbar">
        <div class="edition-pills" role="navigation" aria-label="选择期号">${pills}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a class="btn btn-sm" href="#archive">🗺️ 按地区看全部</a>
          <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-radar="${escapeHtml(ed.slug)}">
            ${bookmarked ? '★ 已收藏本期' : '☆ 收藏本期'}
          </button>
          <button type="button" class="btn btn-sm" data-copy-link="home/${escapeHtml(ed.slug)}" data-copy-label="${escapeHtml(ed.title)}">
            🔗 复制链接
          </button>
        </div>
      </div>

      <header class="broadsheet-header">
        <div class="hero-kicker" style="margin-bottom:4px;">
          <span class="badge badge-crimson">全球大事件 · 每日早报主刊</span>
          <span style="font-size:13px;color:var(--text-muted);">${escapeHtml(ed.subtitle)}</span>
        </div>
        <h1>${escapeHtml(ed.title)}</h1>
        <div class="broadsheet-meta">
          <span>本期收录 <strong>${ed.stats?.total_items || 0}</strong> 条多源核验事件</span>
          ${ed.stats?.non_ai_pct != null ? `<span>非 AI 全球事件占比 <strong>${ed.stats.non_ai_pct}%</strong></span>` : ''}
          ${ed.stats?.languages ? `<span>原始来源语种 <strong>${escapeHtml(ed.stats.languages)}</strong></span>` : ''}
        </div>
        ${(ed.stats?.top_regions || []).length ? `
          <div class="region-quick-strip">
            <span style="font-size:12px;color:var(--text-muted);">本期热点地区：</span>
            ${ed.stats.top_regions.map(r => `<button type="button" class="region-pill" data-jump-region="${escapeHtml(r)}">${escapeHtml(r)} ↗</button>`).join('')}
          </div>
        ` : ''}
        <div class="anchor-nav">
          ${secA.length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-a">🌍 核心大事件</a>' : ''}
          ${(ed.tracking || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-tracking">🔄 持续追踪</a>' : ''}
          ${(ed.D || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-d">🔎 深度观察</a>' : ''}
          ${(ed.B || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-b">🧭 各洲短讯</a>' : ''}
          ${(ed.C || []).length ? '<a class="chip" href="javascript:void(0)" data-scroll-to="sec-c">⚡ 科技与 AI</a>' : ''}
        </div>
      </header>

      ${secAHtml}
      ${trackingHtml}
      ${secDHtml}
      ${secBHtml}
      ${secCHtml}
      ${supplementHtml}
    `;
  }

  /* ==================== 视图 2：跨期全球大事件地区全库 ==================== */
  function renderArchive() {
    const all = getAllGlobalEvents();
    document.title = `地区全库 · 全球大事件 · ${state.data.site?.title || '极轨速览'}`;
    if (!all.length) return '<div class="empty-hint">暂无事件记录</div>';

    // 统计各地区事件数
    const regionCounts = new Map();
    all.forEach(ev => {
      ev.regions.forEach(r => regionCounts.set(r, (regionCounts.get(r) || 0) + 1));
    });
    const sortedRegions = Array.from(regionCounts.entries()).sort((a, b) => b[1] - a[1]);

    const q = state.archiveQuery.trim().toLowerCase();
    const filtered = all.filter(ev => {
      if (state.archiveRegion !== '全部' && !ev.regions.includes(state.archiveRegion)) return false;
      if (state.archiveTier === 'major' && ev.tier !== 'major') return false;
      if (state.archiveTier === 'tracking' && ev.tier !== 'tracking') return false;
      if (state.archiveTier === 'non_ai' && ev.is_ai) return false;
      if (state.archiveTier === 'ai' && !ev.is_ai) return false;
      if (q) {
        const hay = `${ev.title} ${ev.summary} ${ev.judgement} ${ev.regionStr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const tierOpts = [
      { id: 'all', label: '全部事件' },
      { id: 'major', label: '仅看头版重点' },
      { id: 'tracking', label: '追踪与更正' },
      { id: 'non_ai', label: '纯全球时政/经济/社会（非AI）' },
      { id: 'ai', label: '仅看 AI 与科技' },
    ];

    return `
      <div class="section-bar" style="margin-top:0;">
        <h2>🗺️ 全球大事件 · 跨期地区全库</h2>
        <span class="section-bar-sub">汇总全部 ${state.data.radar_editions.length} 期早报 · 共 ${all.length} 条可溯源核验记录</span>
      </div>

      <section class="archive-controls">
        <div class="archive-top-row">
          <input type="search" id="archiveSearchInput" class="archive-search-input" placeholder="在全部全球大事件中筛选关键词（如 厄尔尼诺、中东、印度、芯片…）" value="${escapeHtml(state.archiveQuery)}" />
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${tierOpts.map(opt => `
              <button type="button" class="chip ${state.archiveTier === opt.id ? 'active' : ''}" data-archive-tier="${opt.id}">
                ${opt.label}
              </button>
            `).join('')}
          </div>
        </div>
        <div class="filter-chips">
          <button type="button" class="chip ${state.archiveRegion === '全部' ? 'active' : ''}" data-archive-region="全部">
            全部地区 (${all.length})
          </button>
          ${sortedRegions.map(([reg, cnt]) => `
            <button type="button" class="chip ${state.archiveRegion === reg ? 'active' : ''}" data-archive-region="${escapeHtml(reg)}">
              ${escapeHtml(reg)} (${cnt})
            </button>
          `).join('')}
        </div>
      </section>

      <div style="font-size:13px;color:var(--text-muted);margin-bottom:14px;">
        当前筛选命中 <strong>${filtered.length}</strong> 条全球事件
        ${state.archiveRegion !== '全部' ? ` · 地区：${escapeHtml(state.archiveRegion)}` : ''}
      </div>

      ${filtered.length ? `
        <div class="event-list">
          ${filtered.map(ev => `
            <article class="event-card">
              <div class="event-badges">
                <button type="button" class="badge badge-accent" style="border:none;cursor:pointer;" data-open-radar="${escapeHtml(ev.editionSlug)}" title="打开当期完整早报">
                  ${escapeHtml(ev.editionDate)} 期 ↗
                </button>
                <span class="badge ${ev.tier === 'major' ? 'badge-crimson' : ev.tier === 'tracking' ? 'badge-amber' : 'badge-neutral'}">${escapeHtml(ev.tierLabel)}</span>
                ${ev.regionStr ? `<span class="badge badge-neutral">${escapeHtml(ev.regionStr)}</span>` : ''}
                ${ev.evidence ? `<span class="badge ${evidenceBadgeClass(ev.evidence)}">${escapeHtml(ev.evidence)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(ev.title)}</h3>
              ${ev.updates && ev.updates.length
                ? `<ul class="event-updates" style="margin-top:10px;">${ev.updates.map(u => `<li>${renderInlineMd(u)}</li>`).join('')}</ul>`
                : `<p class="event-text" style="margin-top:10px;">${renderInlineMd(ev.summary)}</p>`}
              ${ev.judgement ? `<div class="event-judgement"><strong>核心判断：</strong>${renderInlineMd(ev.judgement)}</div>` : ''}
              ${renderSourcesRow(ev.sources)}
            </article>
          `).join('')}
        </div>
      ` : '<div class="empty-hint">当前筛选条件下暂无匹配事件，试试切换地区或清空关键词吧</div>'}
    `;
  }

  /* ==================== 视图 2.5：生物医学期刊（癌症与放疗） ==================== */
  function renderBio(targetReportId) {
    const bio = state.data.bio_oncology;
    document.title = `生物医学期刊 · 癌症与放疗 · ${state.data.site?.title || '极轨速览'}`;
    if (!bio) return '<div class="empty-hint">暂无生物医学期刊数据</div>';

    const reports = bio.reports || [];
    const rep = reports.find(r => r.id === targetReportId) || reports[0] || null;
    const papers = bio.papers || [];
    const journals = bio.journals || [];
    const subtopics = bio.subtopics || [];

    // 中文精译速报过滤
    let reportHtml = '';
    if (rep) {
      const allTags = ['全部', ...(rep.tags || [])];
      if (!allTags.includes(state.bioTag)) state.bioTag = '全部';
      const filteredHighlights = state.bioTag === '全部'
        ? (rep.highlights || [])
        : (rep.highlights || []).filter(h => h.tag === state.bioTag);
      const bmKey = `bio:${rep.id}`;
      const bookmarked = isBookmarked(bmKey);

      reportHtml = `
        <section class="special-summary-box" style="border-top:4px solid var(--crimson);">
          <div class="hero-kicker">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <span class="badge badge-crimson">🧬 中文顶刊精选精译</span>
              <span class="badge badge-neutral">${escapeHtml(rep.date)}</span>
              ${reports.length > 1 ? `<span class="badge badge-neutral">共 ${reports.length} 期速报</span>` : ''}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-bio="${escapeHtml(rep.id)}">
                ${bookmarked ? '★ 已收藏本期' : '☆ 收藏本期'}
              </button>
              <button type="button" class="btn btn-sm" data-copy-link="bio/${escapeHtml(rep.id)}" data-copy-label="${escapeHtml(rep.title)}">
                🔗 复制链接
              </button>
            </div>
          </div>
          <h1>${escapeHtml(rep.title)}</h1>
          ${rep.focus_summary ? `<p style="margin:0;color:var(--text-secondary);font-size:14.5px;">${escapeHtml(rep.focus_summary)}</p>` : ''}
          ${rep.executive_summary ? `<div class="special-exec" style="border-left-color:var(--crimson);"><strong>本期总览：</strong>${escapeHtml(rep.executive_summary)}</div>` : ''}
        </section>

        <div class="filter-bar">
          <div class="filter-chips">
            ${allTags.map(tag => `
              <button type="button" class="chip ${state.bioTag === tag ? 'active' : ''}" data-bio-tag="${escapeHtml(tag)}">
                ${escapeHtml(tag)}
              </button>
            `).join('')}
          </div>
          <span style="font-size:13px;color:var(--text-muted);">本期精选 ${filteredHighlights.length} 篇中文精译</span>
        </div>

        <div class="event-list">
          ${filteredHighlights.map(h => `
            <article class="event-card">
              <div class="event-badges">
                <span class="badge badge-crimson">${escapeHtml(h.tag)}</span>
                ${h.entity ? `<span class="badge badge-accent">${escapeHtml(h.entity)}</span>` : ''}
                ${h.stage ? `<span class="badge ${String(h.stage).includes('预印本') ? 'badge-amber' : 'badge-emerald'}">${escapeHtml(h.stage)}</span>` : ''}
                ${h.published_date ? `<span class="badge badge-neutral">${escapeHtml(h.published_date)}</span>` : ''}
                ${h.reading_depth ? `<span class="badge badge-neutral">${escapeHtml(h.reading_depth)}</span>` : ''}
              </div>
              <h3 class="event-card-title">${escapeHtml(h.title)}</h3>
              <p class="event-text" style="margin-top:12px;">${renderInlineMd(h.summary)}</p>
              ${h.significance ? `<div class="event-judgement" style="border-left-color:var(--crimson);"><strong>科研与临床意义：</strong>${renderInlineMd(h.significance)}</div>` : ''}
              ${renderSourcesRow(h.sources)}
            </article>
          `).join('')}
        </div>

        ${(rep.watchlist || []).length ? `
          <section class="watchlist-box">
            <h3>🔬 后续持续关注方向</h3>
            <ul>
              ${rep.watchlist.map(w => `<li>${renderInlineMd(w)}</li>`).join('')}
            </ul>
          </section>
        ` : ''}
      `;
    }

    // 下半区：14 本顶刊实时原始文献检索库
    const q = state.bioQuery.trim().toLowerCase();
    const filteredPapers = papers.filter(p => {
      if (state.bioSubtopic !== 'all' && p.subtopic !== state.bioSubtopic) return false;
      if (state.bioJournal !== '全部' && p.journal !== state.bioJournal) return false;
      if (q) {
        const hay = `${p.title} ${p.summary} ${p.journal} ${p.subtopic_label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return `
      <div class="bio-disclaimer">
        <strong>🧬 生物医学与放射肿瘤学前沿追踪</strong>：${escapeHtml(bio.disclaimer || '')}
        ${bio.fetched_at ? `（实时期刊快照更新于 ${escapeHtml(bio.fetched_at.slice(0, 16).replace('T', ' '))} CST，覆盖 ${journals.length} 本期刊与数据库）` : ''}
      </div>

      ${reportHtml}

      <div class="section-bar">
        <h2>📚 14 本顶刊实时最新文献库</h2>
        <span class="section-bar-sub">红皮 IJROBP · 绿皮 · PRO · Lancet Oncol · JCO · Nature Cancer · Cancer Cell · PubMed · bioRxiv/medRxiv</span>
      </div>

      <section class="archive-controls">
        <div class="archive-top-row">
          <input type="search" id="bioSearchInput" class="archive-search-input" placeholder="检索英文标题、摘要或技术词（如 FLASH、proton、MR-Linac、ADC、SBRT、lung…）" value="${escapeHtml(state.bioQuery)}" />
          <select id="bioJournalSelect" class="bio-select" aria-label="按期刊筛选">
            <option value="全部" ${state.bioJournal === '全部' ? 'selected' : ''}>全部期刊（${papers.length} 篇）</option>
            ${journals.map(j => `<option value="${escapeHtml(j.name)}" ${state.bioJournal === j.name ? 'selected' : ''}>${escapeHtml(j.name)} (${j.count})</option>`).join('')}
          </select>
        </div>
        <div class="filter-chips">
          <button type="button" class="chip ${state.bioSubtopic === 'all' ? 'active' : ''}" data-bio-subtopic="all">
            全部方向 (${papers.length})
          </button>
          ${subtopics.map(st => {
            const cnt = papers.filter(p => p.subtopic === st.id).length;
            return `<button type="button" class="chip ${state.bioSubtopic === st.id ? 'active' : ''}" data-bio-subtopic="${escapeHtml(st.id)}">${escapeHtml(st.label)} (${cnt})</button>`;
          }).join('')}
        </div>
      </section>

      <div style="font-size:13px;color:var(--text-muted);margin-bottom:14px;">
        当前命中 <strong>${filteredPapers.length}</strong> 篇最新公开文献（点击标题直达原始期刊或 PubMed）
      </div>

      ${filteredPapers.length ? `
        <div class="bio-papers-grid">
          ${filteredPapers.slice(0, 80).map(p => {
            const href = safeHref(p.url);
            return `
              <article class="bio-paper-card">
                <div>
                  <div class="event-badges" style="margin-bottom:8px;">
                    <span class="badge ${p.subtopic === 'preprints' ? 'badge-amber' : p.subtopic === 'radiotherapy' ? 'badge-crimson' : p.subtopic === 'rt_tech' ? 'badge-violet' : 'badge-accent'}">${escapeHtml(p.subtopic_label)}</span>
                    <span class="badge badge-neutral">${escapeHtml(p.journal)}</span>
                    ${p.date ? `<span class="badge badge-neutral">${escapeHtml(p.date)}</span>` : ''}
                  </div>
                  <h3 class="bio-paper-title">
                    ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.title)}</a>` : escapeHtml(p.title)}
                  </h3>
                  ${p.summary ? `<p class="bio-paper-summary" style="margin-top:8px;">${escapeHtml(p.summary)}</p>` : ''}
                </div>
                <div class="bio-paper-foot">
                  <span>${p.subtopic === 'preprints' ? '未经同行评审预印本' : '公开期刊 / PubMed 索引'}</span>
                  ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">阅读原文 ↗</a>` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
        ${filteredPapers.length > 80 ? `<div class="empty-hint" style="padding:22px;">当前结果共 ${filteredPapers.length} 篇，已展示最新 80 篇；输入关键词或选择具体期刊可精准定位更多文献。</div>` : ''}
      ` : '<div class="empty-hint">当前筛选条件下暂无匹配文献，试试更换期刊或清空关键词</div>'}
    `;
  }

  /* ==================== 视图 3：前沿专题 ==================== */
  function renderSpecial(targetId) {
    const specials = state.data.specials || [];
    if (!specials.length) return '<div class="empty-hint">暂无前沿专题报告</div>';

    const rep = specials.find(s => s.id === targetId) || specials[0];
    document.title = `${rep.title} · ${state.data.site?.title || '极轨速览'}`;
    const bmKey = `special:${rep.id}`;
    const bookmarked = isBookmarked(bmKey);

    const allTags = ['全部', ...(rep.tags || [])];
    if (!allTags.includes(state.specialTag)) state.specialTag = '全部';
    const filtered = state.specialTag === '全部'
      ? (rep.highlights || [])
      : (rep.highlights || []).filter(h => h.tag === state.specialTag);

    return `
      ${specials.length > 1 ? `
        <div class="edition-toolbar">
          <div class="edition-pills">
            ${specials.map(s => `
              <button type="button" class="chip ${s.id === rep.id ? 'active' : ''}" data-open-special="${escapeHtml(s.id)}">
                ${escapeHtml(s.date)} · ${escapeHtml(s.module_name)}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <section class="special-summary-box">
        <div class="hero-kicker">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="badge badge-accent">${escapeHtml(rep.module_name)}</span>
            <span class="badge badge-neutral">${escapeHtml(rep.date)}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-special="${escapeHtml(rep.id)}">
              ${bookmarked ? '★ 已收藏' : '☆ 收藏专题'}
            </button>
            <button type="button" class="btn btn-sm" data-copy-link="special/${escapeHtml(rep.id)}" data-copy-label="${escapeHtml(rep.title)}">
              🔗 复制链接
            </button>
          </div>
        </div>
        <h1>${escapeHtml(rep.title)}</h1>
        ${rep.focus_summary ? `<p style="margin:0;color:var(--text-secondary);font-size:14.5px;">${escapeHtml(rep.focus_summary)}</p>` : ''}
        ${rep.executive_summary ? `<div class="special-exec"><strong>核心导读：</strong>${escapeHtml(rep.executive_summary)}</div>` : ''}
      </section>

      <div class="filter-bar">
        <div class="filter-chips">
          ${allTags.map(tag => `
            <button type="button" class="chip ${state.specialTag === tag ? 'active' : ''}" data-special-tag="${escapeHtml(tag)}">
              ${escapeHtml(tag)}
            </button>
          `).join('')}
        </div>
        <span style="font-size:13px;color:var(--text-muted);">共 ${filtered.length} 条重点拆解</span>
      </div>

      <div class="event-list">
        ${filtered.map(h => `
          <article class="event-card">
            <div class="event-badges">
              <span class="badge badge-accent">${escapeHtml(h.tag)}</span>
              ${h.entity ? `<span class="badge badge-neutral">${escapeHtml(h.entity)}</span>` : ''}
              ${h.stage ? `<span class="badge badge-emerald">${escapeHtml(h.stage)}</span>` : ''}
              ${h.published_date ? `<span class="badge badge-neutral">${escapeHtml(h.published_date)}</span>` : ''}
              ${h.reading_depth ? `<span class="badge badge-amber">${escapeHtml(h.reading_depth)}</span>` : ''}
            </div>
            <h3 class="event-card-title">${escapeHtml(h.title)}</h3>
            <p class="event-text" style="margin-top:12px;">${renderInlineMd(h.summary)}</p>
            ${h.significance ? `<div class="event-judgement"><strong>关键意义：</strong>${renderInlineMd(h.significance)}</div>` : ''}
            ${renderSourcesRow(h.sources)}
          </article>
        `).join('')}
      </div>

      ${(rep.watchlist || []).length ? `
        <section class="watchlist-box">
          <h3>👀 后续持续关注清单</h3>
          <ul>
            ${rep.watchlist.map(w => `<li>${renderInlineMd(w)}</li>`).join('')}
          </ul>
          ${rep.notes ? `<p style="margin:14px 0 0;font-size:13px;color:var(--text-muted);">${escapeHtml(rep.notes)}</p>` : ''}
        </section>
      ` : ''}
    `;
  }

  /* ==================== 视图 4：热点副刊（工坊热读） ==================== */
  function renderWorkshopList() {
    const list = state.data.workshop || [];
    document.title = `热点副刊 · ${state.data.site?.title || '极轨速览'}`;
    if (!list.length) return '<div class="empty-hint">暂无热点副刊文章</div>';

    const cats = ['全部', ...Array.from(new Set(list.map(x => x.category)))];
    if (!cats.includes(state.workshopCat)) state.workshopCat = '全部';
    const filtered = state.workshopCat === '全部' ? list : list.filter(x => x.category === state.workshopCat);

    return `
      <div class="section-bar" style="margin-top:0;">
        <h2>热点副刊 · 科技与社会图文深读</h2>
        <span class="section-bar-sub">核验信源 · 沉浸排版 · 共 ${filtered.length} 篇</span>
      </div>
      <div class="filter-bar">
        <div class="filter-chips">
          ${cats.map(cat => `
            <button type="button" class="chip ${state.workshopCat === cat ? 'active' : ''}" data-workshop-cat="${escapeHtml(cat)}">
              ${escapeHtml(cat)}
            </button>
          `).join('')}
        </div>
      </div>
      <div class="cards-grid">
        ${filtered.map(renderWorkshopCard).join('')}
      </div>
    `;
  }

  function renderWorkshopArticle(articleId) {
    const list = state.data.workshop || [];
    const idx = list.findIndex(x => x.id === articleId);
    if (idx < 0) return renderWorkshopList();

    const art = list[idx];
    const prevArt = idx > 0 ? list[idx - 1] : null;
    const nextArt = idx < list.length - 1 ? list[idx + 1] : null;
    const bmKey = `workshop:${art.id}`;
    const bookmarked = isBookmarked(bmKey);
    document.title = `${art.title} · ${state.data.site?.title || '极轨速览'}`;

    return `
      <article class="article-reader">
        <div class="reader-topbar">
          <a class="btn btn-sm" href="#workshop">← 返回热点副刊</a>
          <div class="reader-actions">
            <button type="button" class="btn btn-sm ${bookmarked ? 'btn-bookmarked' : ''}" data-bookmark-workshop="${escapeHtml(art.id)}">
              ${bookmarked ? '★ 已收藏' : '☆ 收藏本文'}
            </button>
            <button type="button" class="btn btn-sm" data-copy-link="workshop/${escapeHtml(art.id)}" data-copy-label="${escapeHtml(art.title)}">
              🔗 复制链接
            </button>
          </div>
        </div>

        <span class="badge badge-amber">${escapeHtml(art.category)}</span>
        <h1 class="reader-title">${escapeHtml(art.title)}</h1>
        <div class="reader-meta">
          <span>发布于 ${escapeHtml(art.date)}</span>
          <span>·</span>
          <span>约 ${art.read_minutes || 2} 分钟阅读</span>
          <span>·</span>
          <span>${art.word_count || 0} 字</span>
        </div>

        ${art.lead ? `<blockquote class="reader-lead">${escapeHtml(art.lead)}</blockquote>` : ''}

        ${art.cover ? `
          <figure class="reader-cover" data-zoom-src="${escapeHtml(art.cover)}" data-zoom-cap="${escapeHtml(art.title)}">
            <img src="${escapeHtml(art.cover)}" alt="${escapeHtml(art.title)}" />
          </figure>
        ` : ''}

        ${(art.sections || []).map(sec => `
          <section class="reader-section">
            ${sec.heading ? `<h2>${escapeHtml(sec.heading)}</h2>` : ''}
            ${(sec.paragraphs || []).map(p => `<p>${renderInlineMd(p)}</p>`).join('')}
            ${sec.callout ? `<div class="reader-callout">${renderInlineMd(sec.callout)}</div>` : ''}
            ${(sec.images || []).map(im => `
              <figure class="reader-figure" data-zoom-src="${escapeHtml(im.src)}" data-zoom-cap="${escapeHtml(im.caption || im.alt || '')}">
                <img src="${escapeHtml(im.src)}" alt="${escapeHtml(im.alt || art.title)}" loading="lazy" />
                ${im.caption ? `<figcaption>${escapeHtml(im.caption)}</figcaption>` : ''}
              </figure>
            `).join('')}
          </section>
        `).join('')}

        ${(art.sources || []).length ? `
          <section class="reader-sources">
            <h3>参考信源与一手出处</h3>
            <ul>
              ${art.sources.map(s => {
                const href = safeHref(s.url);
                return href ? `<li><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.label || href)} ↗</a></li>` : '';
              }).join('')}
            </ul>
          </section>
        ` : ''}

        <nav class="reader-pager" aria-label="上下篇切换">
          ${prevArt ? `
            <div class="pager-card" data-open-workshop="${escapeHtml(prevArt.id)}">
              <span class="pager-dir">← 上一篇</span>
              <span class="pager-title">${escapeHtml(prevArt.title)}</span>
            </div>
          ` : '<div></div>'}
          ${nextArt ? `
            <div class="pager-card" data-open-workshop="${escapeHtml(nextArt.id)}" style="text-align:right;">
              <span class="pager-dir">下一篇 →</span>
              <span class="pager-title">${escapeHtml(nextArt.title)}</span>
            </div>
          ` : '<div></div>'}
        </nav>
      </article>
    `;
  }

  /* ==================== 主渲染与路由入口 ==================== */
  function renderApp(keepScroll = false) {
    if (!state.data) return;
    state.route = parseHash();
    updateHeaderNav();

    const mount = $('#appMain');
    if (state.route.view === 'home') {
      mount.innerHTML = renderGlobalMain(state.route.id);
    } else if (state.route.view === 'archive') {
      mount.innerHTML = renderArchive();
    } else if (state.route.view === 'bio') {
      mount.innerHTML = renderBio(state.route.id);
    } else if (state.route.view === 'special') {
      mount.innerHTML = renderSpecial(state.route.id);
    } else if (state.route.view === 'workshop') {
      mount.innerHTML = state.route.id ? renderWorkshopArticle(state.route.id) : renderWorkshopList();
    }
    if (!keepScroll) window.scrollTo({ top: 0, behavior: 'instant' });
    updateReadingProgress();
  }

  /* ==================== 全局站内搜索 ==================== */
  function buildSearchCorpus() {
    const d = state.data;
    if (!d) return [];
    const items = [];

    (d.radar_editions || []).forEach(ed => {
      const pushEvt = (secLabel, ev, text) => {
        items.push({
          scope: 'radar',
          badge: `全球大事件 ${ed.date} · ${secLabel}`,
          title: ev.title,
          text: `${ev.title} ${text || ''} ${ev.region || ''}`,
          snippet: text || '',
          hash: `home/${ed.slug}`,
        });
      };
      (ed.A || []).forEach(ev => pushEvt('头版重点', ev, `${ev.core_facts || ''} ${ev.judgement || ''}`));
      (ed.tracking || []).forEach(ev => pushEvt('持续追踪', ev, (ev.updates || []).join(' ')));
      (ed.D || []).forEach(ev => pushEvt('深度观察', ev, `${ev.background || ''} ${ev.known_facts || ''}`));
      (ed.B || []).forEach(ev => pushEvt('各洲短讯', ev, ev.summary || ''));
      (ed.C || []).forEach(ev => pushEvt('科技与AI', ev, `${ev.whats_new || ''} ${ev.impact || ''}`));
    });

    const bio = d.bio_oncology;
    if (bio) {
      (bio.reports || []).forEach(rep => {
        (rep.highlights || []).forEach(h => {
          items.push({
            scope: 'bio',
            badge: `生物医学精译 · ${h.entity || h.tag}`,
            title: h.title,
            text: `${h.title} ${h.entity || ''} ${h.summary || ''} ${h.significance || ''}`,
            snippet: h.summary || h.significance || '',
            hash: `bio/${rep.id}`,
          });
        });
      });
      (bio.papers || []).forEach(p => {
        items.push({
          scope: 'bio',
          badge: `生物顶刊 · ${p.journal}`,
          title: p.title,
          text: `${p.title} ${p.journal || ''} ${p.summary || ''} ${p.subtopic_label || ''}`,
          snippet: p.summary || '',
          hash: 'bio',
        });
      });
    }

    (d.specials || []).forEach(sp => {
      (sp.highlights || []).forEach(h => {
        items.push({
          scope: 'special',
          badge: `前沿专题 · ${sp.module_name}`,
          title: h.title,
          text: `${h.title} ${h.entity || ''} ${h.summary || ''} ${h.significance || ''}`,
          snippet: h.summary || h.significance || '',
          hash: `special/${sp.id}`,
        });
      });
    });

    (d.workshop || []).forEach(w => {
      const bodyTxt = (w.sections || []).map(s => `${s.heading || ''} ${(s.paragraphs || []).join(' ')}`).join(' ');
      items.push({
        scope: 'workshop',
        badge: `热点副刊 · ${w.category}`,
        title: w.title,
        text: `${w.title} ${w.lead || ''} ${bodyTxt}`,
        snippet: w.lead || bodyTxt.slice(0, 120),
        hash: `workshop/${w.id}`,
      });
    });
    return items;
  }

  let searchCorpus = null;
  function highlightText(str, q) {
    const safe = escapeHtml(str);
    if (!q) return safe;
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${esc})`, 'gi'), '<mark>$1</mark>');
  }

  function runSearch() {
    const q = ($('#searchInput')?.value || '').trim();
    const box = $('#searchResults');
    if (!box) return;
    if (!q) {
      box.innerHTML = '<div class="empty-hint">输入关键词即可跨全球大事件、前沿专题与热点副刊即时检索</div>';
      return;
    }
    if (!searchCorpus) searchCorpus = buildSearchCorpus();
    const ql = q.toLowerCase();
    const hits = searchCorpus
      .filter(it => (state.searchScope === 'all' || it.scope === state.searchScope) && it.text.toLowerCase().includes(ql))
      .slice(0, 30);

    if (!hits.length) {
      box.innerHTML = `<div class="empty-hint">没有找到包含「${escapeHtml(q)}」的内容</div>`;
      return;
    }
    box.innerHTML = hits.map(h => `
      <div class="search-item" data-search-go="${escapeHtml(h.hash)}">
        <div class="search-item-head">
          <span class="badge badge-neutral">${escapeHtml(h.badge)}</span>
        </div>
        <div class="search-item-title">${highlightText(h.title, q)}</div>
        <div class="search-item-snippet">${highlightText(h.snippet.slice(0, 160), q)}</div>
      </div>
    `).join('');
  }

  function openSearchModal() {
    $('#searchModal')?.classList.remove('hidden');
    setTimeout(() => $('#searchInput')?.focus(), 20);
  }
  function closeSearchModal() {
    $('#searchModal')?.classList.add('hidden');
  }

  /* ==================== 收藏夹弹窗 ==================== */
  function renderBookmarksList() {
    const box = $('#bookmarksList');
    if (!box) return;
    if (!state.bookmarks.length) {
      box.innerHTML = '<div class="empty-hint">还没有收藏内容，阅读时点一下「☆ 收藏」就会存在这里</div>';
      return;
    }
    box.innerHTML = state.bookmarks.map(b => `
      <div class="bookmark-item" data-bm-go="${escapeHtml(b.hash)}">
        <div class="bookmark-info">
          <span class="badge badge-neutral">${escapeHtml(b.badge)}</span>
          <div class="bookmark-title">${escapeHtml(b.title)}</div>
        </div>
        <button type="button" class="ghost-btn" data-bm-del="${escapeHtml(b.key)}">移除</button>
      </div>
    `).join('');
  }

  function openBookmarksModal() {
    renderBookmarksList();
    $('#bookmarksModal')?.classList.remove('hidden');
  }
  function closeBookmarksModal() {
    $('#bookmarksModal')?.classList.add('hidden');
  }

  /* ==================== 图片放大灯箱 ==================== */
  function openLightbox(src, caption) {
    $('#lightboxImg').src = src;
    $('#lightboxImg').alt = caption || '';
    $('#lightboxCaption').textContent = caption || '';
    $('#imageLightbox')?.classList.remove('hidden');
  }
  function closeLightbox() {
    $('#imageLightbox')?.classList.add('hidden');
    $('#lightboxImg').src = '';
  }

  /* ==================== 滚动进度条与回到顶部 ==================== */
  function updateReadingProgress() {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pct = Math.min(100, Math.max(0, (scrollTop / docH) * 100));
    const bar = $('#readingProgress');
    if (bar) bar.style.width = `${pct.toFixed(1)}%`;
    const btn = $('#backTopBtn');
    if (btn) btn.classList.toggle('hidden', scrollTop < 360);
  }

  /* ==================== 事件绑定 ==================== */
  function bindEvents() {
    window.addEventListener('hashchange', () => renderApp(false));
    window.addEventListener('scroll', updateReadingProgress, { passive: true });

    $('#themeToggleBtn')?.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    $$('.font-btn').forEach(btn => {
      btn.addEventListener('click', () => applyFont(btn.dataset.fontSize));
    });

    $('#searchOpenBtn')?.addEventListener('click', openSearchModal);
    $('#searchCloseBtn')?.addEventListener('click', closeSearchModal);
    $('#searchModal')?.addEventListener('click', e => {
      if (e.target.id === 'searchModal') closeSearchModal();
      const go = e.target.closest('[data-search-go]');
      if (go) {
        closeSearchModal();
        navigate(go.dataset.searchGo);
      }
    });
    $('#searchInput')?.addEventListener('input', runSearch);
    $('#searchFilters')?.addEventListener('click', e => {
      const chip = e.target.closest('[data-scope]');
      if (!chip) return;
      state.searchScope = chip.dataset.scope;
      $$('#searchFilters .chip').forEach(c => c.classList.toggle('active', c === chip));
      runSearch();
    });

    $('#bookmarksOpenBtn')?.addEventListener('click', openBookmarksModal);
    $('#bookmarksCloseBtn')?.addEventListener('click', closeBookmarksModal);
    $('#bookmarksClearBtn')?.addEventListener('click', () => {
      state.bookmarks = [];
      localStorage.setItem(STORAGE_BOOKMARKS, '[]');
      updateBookmarkBadge();
      renderBookmarksList();
      showToast('已清空收藏夹');
    });
    $('#bookmarksModal')?.addEventListener('click', e => {
      if (e.target.id === 'bookmarksModal') closeBookmarksModal();
      const del = e.target.closest('[data-bm-del]');
      if (del) {
        e.stopPropagation();
        state.bookmarks = state.bookmarks.filter(b => b.key !== del.dataset.bmDel);
        localStorage.setItem(STORAGE_BOOKMARKS, JSON.stringify(state.bookmarks));
        updateBookmarkBadge();
        renderBookmarksList();
        return;
      }
      const go = e.target.closest('[data-bm-go]');
      if (go) {
        closeBookmarksModal();
        navigate(go.dataset.bmGo);
      }
    });

    $('#lightboxCloseBtn')?.addEventListener('click', closeLightbox);
    $('#imageLightbox')?.addEventListener('click', e => {
      if (e.target.id === 'imageLightbox') closeLightbox();
    });

    $('#backTopBtn')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearchModal();
      } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        openSearchModal();
      } else if (e.key === 'Escape') {
        closeSearchModal();
        closeBookmarksModal();
        closeLightbox();
      }
    });

    // 地区全库 & 生物医学实时输入框筛选
    $('#appMain')?.addEventListener('input', e => {
      if (e.target.id === 'archiveSearchInput') {
        state.archiveQuery = e.target.value;
        const pos = e.target.selectionStart || 0;
        renderApp(true);
        const nextInput = $('#archiveSearchInput');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      } else if (e.target.id === 'bioSearchInput') {
        state.bioQuery = e.target.value;
        const pos = e.target.selectionStart || 0;
        renderApp(true);
        const nextInput = $('#bioSearchInput');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      }
    });

    $('#appMain')?.addEventListener('change', e => {
      if (e.target.id === 'bioJournalSelect') {
        state.bioJournal = e.target.value || '全部';
        renderApp(true);
      }
    });

    // 主内容区交互委托
    $('#appMain')?.addEventListener('click', e => {
      const wCard = e.target.closest('[data-open-workshop]');
      if (wCard) {
        navigate(`workshop/${encodeURIComponent(wCard.dataset.openWorkshop)}`);
        return;
      }
      const rCard = e.target.closest('[data-open-radar]');
      if (rCard) {
        navigate(`home/${encodeURIComponent(rCard.dataset.openRadar)}`);
        return;
      }
      const jumpReg = e.target.closest('[data-jump-region]');
      if (jumpReg) {
        state.archiveRegion = jumpReg.dataset.jumpRegion;
        state.archiveTier = 'all';
        navigate('archive');
        return;
      }
      const archReg = e.target.closest('[data-archive-region]');
      if (archReg) {
        state.archiveRegion = archReg.dataset.archiveRegion;
        renderApp(true);
        return;
      }
      const archTier = e.target.closest('[data-archive-tier]');
      if (archTier) {
        state.archiveTier = archTier.dataset.archiveTier;
        renderApp(true);
        return;
      }
      const sCard = e.target.closest('[data-open-special]');
      if (sCard) {
        navigate(`special/${encodeURIComponent(sCard.dataset.openSpecial)}`);
        return;
      }
      const wCat = e.target.closest('[data-workshop-cat]');
      if (wCat) {
        state.workshopCat = wCat.dataset.workshopCat;
        renderApp(true);
        return;
      }
      const sTag = e.target.closest('[data-special-tag]');
      if (sTag) {
        state.specialTag = sTag.dataset.specialTag;
        renderApp(true);
        return;
      }
      const bioTag = e.target.closest('[data-bio-tag]');
      if (bioTag) {
        state.bioTag = bioTag.dataset.bioTag;
        renderApp(true);
        return;
      }
      const bioSub = e.target.closest('[data-bio-subtopic]');
      if (bioSub) {
        state.bioSubtopic = bioSub.dataset.bioSubtopic;
        renderApp(true);
        return;
      }
      const bmBio = e.target.closest('[data-bookmark-bio]');
      if (bmBio) {
        const rep = (state.data.bio_oncology?.reports || []).find(x => x.id === bmBio.dataset.bookmarkBio);
        if (rep) {
          toggleBookmark({ key: `bio:${rep.id}`, badge: `生物医学 · ${rep.date}`, title: rep.title, hash: `bio/${rep.id}` });
          renderApp(true);
        }
        return;
      }
      const scrollBtn = e.target.closest('[data-scroll-to]');
      if (scrollBtn) {
        const target = document.getElementById(scrollBtn.dataset.scrollTo);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const copyBtn = e.target.closest('[data-copy-link]');
      if (copyBtn) {
        copyShareUrl(copyBtn.dataset.copyLink, copyBtn.dataset.copyLabel || '当前页面');
        return;
      }
      const zoomEl = e.target.closest('[data-zoom-src]');
      if (zoomEl) {
        openLightbox(zoomEl.dataset.zoomSrc, zoomEl.dataset.zoomCap || '');
        return;
      }
      const bmW = e.target.closest('[data-bookmark-workshop]');
      if (bmW) {
        const art = (state.data.workshop || []).find(x => x.id === bmW.dataset.bookmarkWorkshop);
        if (art) {
          toggleBookmark({ key: `workshop:${art.id}`, badge: `热点副刊 · ${art.category}`, title: art.title, hash: `workshop/${art.id}` });
          renderApp(true);
        }
        return;
      }
      const bmR = e.target.closest('[data-bookmark-radar]');
      if (bmR) {
        const ed = (state.data.radar_editions || []).find(x => x.slug === bmR.dataset.bookmarkRadar);
        if (ed) {
          toggleBookmark({ key: `radar:${ed.slug}`, badge: `全球大事件 · ${ed.date}`, title: ed.title, hash: `home/${ed.slug}` });
          renderApp(true);
        }
        return;
      }
      const bmS = e.target.closest('[data-bookmark-special]');
      if (bmS) {
        const sp = (state.data.specials || []).find(x => x.id === bmS.dataset.bookmarkSpecial);
        if (sp) {
          toggleBookmark({ key: `special:${sp.id}`, badge: `前沿专题 · ${sp.module_name}`, title: sp.title, hash: `special/${sp.id}` });
          renderApp(true);
        }
      }
    });
  }

  async function boot() {
    loadPreferences();
    bindEvents();
    try {
      state.data = await loadData();
      renderApp(false);
    } catch (err) {
      $('#appMain').innerHTML = `<div class="empty-hint">内容加载失败：${escapeHtml(err?.message || '未知错误')}</div>`;
    }
  }

  boot();
})();
