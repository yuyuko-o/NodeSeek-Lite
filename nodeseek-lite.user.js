// ==UserScript==
// @name         NodeSeek Lite（轻量高性能版）
// @namespace    https://github.com/yuyuko-o/NodeSeek-Lite
// @version      1.0.14
// @description  专为老旧设备打造的轻量级 NodeSeek 增强脚本：深浅主题、阅读字号、去侧栏广告、隐藏签名、轻量楼中楼、自动翻页、折叠长回复、外链直达与去 AFF、自动签到、用户等级与标签、侧栏热榜、私信增强。
// @author       yuyuko-o
// @license      MIT
// @homepageURL  https://github.com/yuyuko-o/NodeSeek-Lite
// @supportURL   https://github.com/yuyuko-o/NodeSeek-Lite/issues
// @match        https://www.nodeseek.com/*
// @match        https://nodeseek.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      api.222556.xyz
// ==/UserScript==

(function () {
  'use strict';

  if (window !== window.top) return;

  const VERSION = '1.0.14';
  const CFG_KEY = 'nsl_config_v1';
  const TAGS_KEY = 'nsl_user_tags_v1';
  const LEVELS_KEY = 'nsl_user_levels_v1';
  const HOT_CACHE_KEY = 'nsl_hot_cache_v1';
  const SIGN_KEY = 'nsl_attendance_day_v1';
  const CHANNEL_NAME = 'nodeseek-lite-sync-v1';

  const DEFAULT_CFG = Object.freeze({
    theme: 'system',          // 'light' | 'dark' | 'system'
    fontSize: 14,             // 14 | 16
    hideAds: true,
    hideSignatures: true,
    nestedComments: true,
    fullThreadNested: true,
    replyDock: true,
    autoPagination: false,
    collapseLong: true,
    directLinks: true,
    cleanAff: true,
    affWhitelist: [],         // string[]
    attendance: 'off',        // 'off' | 'fixed' | 'random'
    showUserLevels: true,
    showUserLevelsInList: false,
    showUserTags: true,
    showHotRanking: true,
    pmEnhance: true,
  });

  const AFF_PARAMS = new Set([
    'aff', 'affid', 'aff_id', 'affiliate', 'affiliate_id',
    'ref', 'refid', 'ref_id', 'refer', 'referrer', 'referral', 'referral_code',
    'invite', 'invite_code', 'inviter', 'promocode', 'promo', 'coupon',
    'cps', 'clickid', 'click_id', 'partner', 'via',
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  ]);

  /* ===================== 1. 配置存储与跨标签页同步 ===================== */
  function loadCfg() {
    try {
      const raw = GM_getValue(CFG_KEY, null);
      if (!raw || typeof raw !== 'object') return { ...DEFAULT_CFG };
      return {
        ...DEFAULT_CFG,
        ...raw,
        affWhitelist: Array.isArray(raw.affWhitelist) ? raw.affWhitelist : [],
      };
    } catch {
      return { ...DEFAULT_CFG };
    }
  }

  function diffCfgKeys(prev, next) {
    const changed = [];
    for (const k of Object.keys(DEFAULT_CFG)) {
      const a = prev[k];
      const b = next[k];
      if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length || a.some((v, i) => v !== b[i])) changed.push(k);
      } else if (a !== b) {
        changed.push(k);
      }
    }
    return changed;
  }

  let cfg = loadCfg();
  const listeners = new Set();
  let bc = null;
  try {
    if (typeof BroadcastChannel === 'function') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (ev) => {
        const d = ev && ev.data;
        if (!d) return;
        if (d.type === 'cfg') {
          const prev = cfg;
          cfg = loadCfg();
          const keys = Array.isArray(d.keys) ? d.keys : diffCfgKeys(prev, cfg);
          applyRootAttrs();
          if (keys.length) listeners.forEach((fn) => { try { fn('cfg', keys); } catch {} });
        } else if (d.type === 'tags') {
          listeners.forEach((fn) => { try { fn('tags', null); } catch {} });
        }
      };
    }
  } catch { bc = null; }

  function saveCfg(patch) {
    const prev = cfg;
    const next = { ...cfg, ...patch };
    const keys = diffCfgKeys(prev, next);
    cfg = next;
    try { GM_setValue(CFG_KEY, cfg); } catch {}
    applyRootAttrs();
    if (keys.length) {
      listeners.forEach((fn) => { try { fn('cfg', keys); } catch {} });
      try { bc?.postMessage({ type: 'cfg', keys }); } catch {}
    }
  }

  function loadTags() {
    try {
      const raw = GM_getValue(TAGS_KEY, null);
      return raw && typeof raw === 'object' ? raw : {};
    } catch { return {}; }
  }
  function saveTags(map) {
    try { GM_setValue(TAGS_KEY, map); } catch {}
    listeners.forEach((fn) => { try { fn('tags'); } catch {} });
    try { bc?.postMessage({ type: 'tags' }); } catch {}
  }

  function pageKind(pathname = location.pathname) {
    if (/^\/post-\d+(?:-\d+)?\/?$/.test(pathname)) return 'post';
    if (/^\/notification\/?$/.test(pathname)) return 'notification';
    if (/^\/space\/\d+\/?$/.test(pathname)) return 'profile';
    if (/^\/(?:$|categories\/)/.test(pathname)) return 'list';
    return 'other';
  }

  /* ===================== 2. 首屏无闪烁样式（极简 CSS，零 :has()） ===================== */
  const darkMedia = matchMedia('(prefers-color-scheme: dark)');

  function resolvedTheme() {
    return cfg.theme === 'system' ? (darkMedia.matches ? 'dark' : 'light') : cfg.theme;
  }

  function applyRootAttrs() {
    const root = document.documentElement;
    if (!root) return;
    root.dataset.nslTheme = resolvedTheme();
    const fs = [14, 16, 18].includes(Number(cfg.fontSize)) ? Number(cfg.fontSize) : 14;
    root.dataset.nslFont = String(fs);
    root.dataset.nslHideAds = cfg.hideAds ? '1' : '0';
    root.dataset.nslHideSig = cfg.hideSignatures ? '1' : '0';
    root.dataset.nslPage = pageKind();
  }

  const LITE_CSS = `
/* ===== NodeSeek Lite · 复刻 NodeSeek Flow 视觉美学（零 :has()，极致轻量） ===== */
:root{
  --nsl-font-sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  --nsl-font-mono:ui-monospace,SFMono-Regular,Consolas,monospace;
  --nsl-font-list-title:14px;
  --nsl-font-post-title:20px;
  --nsl-font-body:14.5px;
  --nsl-font-comment:14px;
  --nsl-bg:#f2f3f5;--nsl-surface:#fff;--nsl-soft:#f1f5f9;--nsl-text:#1e293b;--nsl-visited:#94a3b8;
  --nsl-secondary:#475569;--nsl-muted:#64748b;--nsl-line:#e2e8f0;--nsl-accent:#237e6d;
  --nsl-shadow:0 3px 5px 0 rgb(0 0 0 / 4%);--nsl-reply-bg:#f1f5f9;--nsl-reply-line:#cbd5e1;
}
:root[data-nsl-theme="dark"]{
  --nsl-bg:#1c2128;--nsl-surface:#22272e;--nsl-soft:#373e47;--nsl-text:#adbac7;--nsl-visited:#8b98a8;
  --nsl-secondary:#adbac7;--nsl-muted:#9caab8;--nsl-line:#444c56;--nsl-accent:#82cbb6;
  --nsl-shadow:0 0 0 1px #444c56;--nsl-reply-bg:#252e3b;--nsl-reply-line:#566171;
  color-scheme:dark;
}
:root[data-nsl-theme="light"]{color-scheme:light}
:root[data-nsl-font="16"]{--nsl-font-list-title:16px;--nsl-font-post-title:22px;--nsl-font-body:16px;--nsl-font-comment:16px}
:root[data-nsl-font="18"]{--nsl-font-list-title:18px;--nsl-font-post-title:24px;--nsl-font-body:18px;--nsl-font-comment:17px}

/* 全局骨架与顶栏 */
html[data-nsl-theme] body{
  --text-color:var(--nsl-text);--link-color:var(--nsl-secondary);--link-hover-color:var(--nsl-text);
  --bg-main-color:var(--nsl-surface);--bg-sub-color:var(--nsl-soft);--main-color:var(--nsl-accent);--sub-color:var(--nsl-accent);
  background:var(--nsl-bg)!important;color:var(--nsl-text)!important;font-family:var(--nsl-font-sans);font-size:13px;line-height:1.6
}
html[data-nsl-theme] body>header{position:relative!important;height:auto!important;min-height:58px;background:var(--nsl-surface)!important;box-shadow:none!important;border:0!important;z-index:10}
html[data-nsl-theme] #nsk-head{display:flex;align-items:center;gap:18px;min-height:58px;height:auto;width:calc(100% - 48px);max-width:1080px;margin:0 auto;padding:0;box-sizing:border-box;color:var(--nsl-text);background:var(--nsl-surface)!important}
html[data-nsl-theme] #nsk-head a{color:var(--nsl-text)}
html[data-nsl-theme] #nsk-head .site-title img{max-height:28px!important;width:auto}
html[data-nsl-theme] #nsk-head .search-box{background:var(--nsl-soft);border:0;border-radius:6px}
html[data-nsl-theme] #nsk-head .search-box input{background:transparent;color:var(--nsl-text);border:0;box-shadow:none}
html[data-nsl-theme] #nsk-frame{width:100%;max-width:1128px;padding:0 24px;margin:0 auto;box-sizing:border-box;background:transparent!important;overflow:visible;box-shadow:none!important;border-radius:0;min-height:calc(100vh - 58px)}
html[data-nsl-theme] #nsk-body{position:relative;width:100%;max-width:1080px;display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:20px;align-items:start;box-sizing:border-box;padding:0;margin:24px auto;background:transparent!important;border:0;border-radius:0;box-shadow:none!important}
html[data-nsl-theme] #nsk-body-left{min-width:0;padding:0;width:100%;grid-column:1}
html[data-nsl-theme] #nsk-right-panel-container{grid-column:2;display:block!important;width:260px;min-width:0;margin:0;padding:0}
html[data-nsl-theme] #nsk-left-panel-container{width:108px}
html[data-nsl-theme] #nsk-left-panel-container .category-list{background:var(--nsl-surface)!important;border:0!important;border-radius:10px!important;box-shadow:var(--nsl-shadow)!important;padding:8px!important;margin:0!important;width:108px!important;box-sizing:border-box}
html[data-nsl-theme] #nsk-left-panel-container .category-list h4{display:none!important}
html[data-nsl-theme] #nsk-left-panel-container .category-list ul{display:grid;gap:2px;margin:0!important;padding:0!important;list-style:none}
html[data-nsl-theme] #nsk-left-panel-container .category-list li{opacity:1!important;margin:0!important;padding:0!important;list-style:none}
html[data-nsl-theme] #nsk-left-panel-container .category-list li>a{display:flex!important;align-items:center;justify-content:flex-start;gap:7px;min-height:32px;padding:6px 10px!important;border-radius:6px!important;color:var(--nsl-text)!important;font-size:13px!important;line-height:1.5;text-decoration:none!important;background:transparent!important;box-sizing:border-box}
html[data-nsl-theme] #nsk-left-panel-container .category-list li>a svg{width:15px;height:15px;flex-shrink:0;color:var(--nsl-muted)!important}
html[data-nsl-theme] #nsk-left-panel-container .category-list li>a:hover{background:var(--nsl-soft)!important}
html[data-nsl-theme] #nsk-left-panel-container .category-list li>a.nsl-cat-active{background:var(--nsl-soft)!important;color:var(--nsl-text)!important;font-weight:600}
html[data-nsl-theme] #nsk-left-panel-container .category-list li>a.nsl-cat-active svg{color:var(--nsl-accent)!important}

/* 置顶轮播条（修复原站固定高度裁切 + 对齐卡片风格） */
html[data-nsl-theme] .topic-carousel-wrapper{min-width:0;margin:0 0 12px!important;padding:0 16px!important;background:var(--nsl-surface)!important;border:0!important;border-radius:10px!important;box-shadow:var(--nsl-shadow)!important;box-sizing:border-box}
html[data-nsl-theme] #nsk-body-left .topic-carousel-panel{display:grid!important;grid-template-columns:minmax(0,1fr);height:auto!important;min-height:0!important;position:relative;overflow:hidden;box-shadow:none!important;border:0!important;margin:0!important;padding:0!important;background:transparent!important}
html[data-nsl-theme] #nsk-body-left .topic-carousel-item{grid-area:1/1;position:relative!important;inset:auto!important;width:100%!important;height:auto!important;min-width:0;box-sizing:border-box;padding:14px 0 8px!important;border:0!important;background:transparent!important;display:flex;align-items:flex-start;gap:14px}
html[data-nsl-theme] #nsk-body-left .topic-carousel-item .avatar-normal{width:36px!important;height:36px!important;border-radius:7px!important;box-shadow:none!important;flex-shrink:0}
html[data-nsl-theme] #nsk-body-left .topic-carousel-item .post-list-content{margin:0;flex:1;min-width:0;padding-right:52px}
html[data-nsl-theme] #nsk-body-left .topic-carousel-item .post-title,
html[data-nsl-theme] #nsk-body-left .topic-carousel-item .post-title>a{margin:0;font-size:var(--nsl-font-list-title)!important;font-weight:500;line-height:1.5;color:var(--nsl-text)!important}
html[data-nsl-theme] #nsk-body-left .topic-carousel-item .post-info{display:flex;align-items:center;flex-wrap:wrap;margin-top:5px;min-height:22px;gap:4px 8px;font-size:12px;line-height:1.5;color:var(--nsl-muted)}
html[data-nsl-theme] #nsk-body-left .topic-carousel-item .info-comments-count{position:absolute;right:0;top:50%;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:24px;padding:0 8px;border-radius:5px;background:var(--nsl-soft);color:var(--nsl-secondary);font-size:12px;font-variant-numeric:tabular-nums}
html[data-nsl-theme] .topic-carousel-panel .carousel-mask{display:none!important}
html[data-nsl-theme] .topic-carousel-index-wrapper{display:flex;justify-content:center;align-items:center;gap:2px;padding:2px 0 8px;margin:0;min-height:24px;box-sizing:border-box}
html[data-nsl-theme] .topic-carousel-index-item{display:flex;align-items:center;justify-content:center;width:22px;height:20px;margin:0;padding:0;border:0;border-radius:5px;background:transparent!important;cursor:pointer}
html[data-nsl-theme] .topic-carousel-index-item::after{content:"";display:block;width:6px;height:6px;border-radius:4px;background:#cbd5e1;transition:width .15s}
html[data-nsl-theme] .topic-carousel-index-item.current-carousel-index-item::after{width:16px;background:var(--nsl-accent)}
html[data-nsl-theme="dark"] .topic-carousel-index-item::after{background:#525c6a}
html[data-nsl-theme="dark"] .topic-carousel-index-item.current-carousel-index-item::after{background:var(--nsl-accent)}
html[data-nsl-theme] body>footer,html[data-nsl-theme] #nsk-frame~footer{background:transparent!important;color:var(--nsl-muted);margin:30px auto 0;max-width:1128px;padding:0 24px;box-sizing:border-box;border:0;box-shadow:none}

/* 通用圆角卡片 */
html[data-nsl-theme] .nsk-post,html[data-nsl-theme] .comment-container,html[data-nsl-theme] #nsk-body-left>.post-list,html[data-nsl-theme] #nsk-right-panel-container>.nsk-panel,html[data-nsl-theme] #nsk-right-panel-container>.user-card{
  border:0!important;border-radius:10px!important;background:var(--nsl-surface)!important;color:var(--nsl-text)!important;box-shadow:var(--nsl-shadow)!important
}

/* 帖子列表（首页 / 拼车 / 内版 / 全部板块通用，列表字号全局生效） */
html[data-nsl-theme] #nsk-body-left>.post-list{margin:0;padding:0 16px!important}
html[data-nsl-theme] #nsk-body-left .post-list-controler{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:0 0 12px;padding:10px 14px;background:var(--nsl-surface)!important;border-radius:10px;box-shadow:var(--nsl-shadow);color:var(--nsl-muted)}
html[data-nsl-theme] #nsk-body-left .sorter{display:flex;align-items:center;border:0;border-radius:6px;background:var(--nsl-soft);padding:4px;margin:0;gap:4px}
html[data-nsl-theme] #nsk-body-left .sorter>a{padding:4px 10px;border-radius:4px;background:transparent;color:var(--nsl-muted);line-height:1.5}
html[data-nsl-theme] #nsk-body-left .sorter>a.selected{background:var(--nsl-surface);color:var(--nsl-text);box-shadow:0 1px 2px #0001}
html[data-nsl-theme] #nsk-body-left .post-list .post-list-item{position:relative;padding:14px 0!important;border-bottom:1px solid var(--nsl-line)!important;background:transparent!important;gap:14px;align-items:flex-start;min-width:0}
html[data-nsl-theme] #nsk-body-left .post-list .post-list-item:last-child{border-bottom:0!important}
html[data-nsl-theme] #nsk-body-left .post-list .avatar-normal{width:36px!important;height:36px!important;border-radius:7px!important;box-shadow:none!important;object-fit:cover;flex-shrink:0}
html[data-nsl-theme] #nsk-body-left .post-list .post-list-content{margin:0;flex:1;min-width:0;padding-right:52px}
html[data-nsl-theme] #nsk-body-left .post-list .post-title,
html[data-nsl-theme] #nsk-body-left .post-list .post-title>a{
  margin:0;font-size:var(--nsl-font-list-title)!important;font-weight:500;line-height:1.5;overflow-wrap:anywhere;color:var(--nsl-text)!important
}
html[data-nsl-theme] #nsk-body-left .post-list .post-title>a[href]:visited{color:var(--nsl-visited)!important}
html[data-nsl-theme] #nsk-body-left .post-list .post-title>a:hover{text-decoration:underline;text-underline-offset:3px}
html[data-nsl-theme] #nsk-body-left .post-list .post-info{display:flex;align-items:center;flex-wrap:wrap;margin-top:5px;min-height:22px;gap:4px 8px;font-size:12px;line-height:1.5;color:var(--nsl-muted)}
html[data-nsl-theme] #nsk-body-left .post-list .post-info a{color:var(--nsl-muted)}
html[data-nsl-theme] #nsk-body-left .post-list .info-author{font-weight:500;color:var(--nsl-secondary)}
html[data-nsl-theme] #nsk-body-left .post-list .post-category{position:static;display:inline-block;order:-1;height:auto;line-height:1.6;padding:1px 6px;border:0;border-radius:4px;background:var(--nsl-soft)!important;color:var(--nsl-secondary)!important;font-size:11px;box-shadow:none}
html[data-nsl-theme] #nsk-body-left .post-list .info-comments-count{position:absolute;right:0;top:50%;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:24px;padding:0 8px;border-radius:5px;background:var(--nsl-soft);color:var(--nsl-secondary);font-size:12px;font-variant-numeric:tabular-nums}
html[data-nsl-theme] .post-list .info-comments-count>svg{display:none!important}
/* 页码选择器（像素级复刻 NodeSeek Flow：细折线箭头 + 透明底细横线当前页） */
html[data-nsl-theme] .nsk-pager{margin:0!important;padding:6px 0!important;display:flex;align-items:center;gap:3px!important;flex-wrap:wrap;color:var(--nsl-muted)!important;font-family:var(--nsl-font-sans)!important;font-size:12px!important;line-height:1!important}
html[data-nsl-theme] .comment-container .nsk-pager{padding:8px 20px!important;justify-content:flex-end}
html[data-nsl-theme] .nsk-pager a,
html[data-nsl-theme] .nsk-pager span,
html[data-nsl-theme] .nsk-pager .pager-next,
html[data-nsl-theme] .nsk-pager .pager-prev,
html[data-nsl-theme] .nsk-pager .pager-pos{
  margin:0!important;box-sizing:border-box;display:inline-flex!important;align-items:center;justify-content:center;
  min-width:26px!important;height:26px!important;line-height:1!important;padding:0 7px!important;
  border:0!important;border-radius:5px!important;box-shadow:none!important;background:transparent!important;
  color:var(--nsl-muted)!important;font-family:var(--nsl-font-sans)!important;font-size:12px!important;font-weight:400;text-decoration:none!important
}
html[data-nsl-theme] .nsk-pager a:hover{background:var(--nsl-soft)!important;color:var(--nsl-text)!important}
html[data-nsl-theme] .nsk-pager .pager-pos.pager-cur{position:relative;background:transparent!important;color:var(--nsl-text)!important;box-shadow:none!important;font-weight:700!important}
html[data-nsl-theme] .nsk-pager .pager-pos.pager-cur::after{content:"";position:absolute;width:12px;height:2px;border-radius:2px;background:currentColor;bottom:2px;left:50%;transform:translateX(-50%)}
html[data-nsl-theme] .nsk-pager .triangle-left,
html[data-nsl-theme] .nsk-pager .triangle-right{
  display:inline-block!important;width:7px!important;min-width:7px!important;height:7px!important;padding:0!important;margin:0!important;
  border:0!important;border-top:1.5px solid currentColor!important;border-right:1.5px solid currentColor!important;
  border-radius:0!important;background:transparent!important;transform:rotate(45deg)
}
html[data-nsl-theme] .nsk-pager .triangle-left{transform:rotate(225deg)}

/* 帖子详情页（完全对齐 NodeSeek Flow 卡片排版） */
html[data-nsl-theme] .nsk-post{display:flow-root;padding:22px 24px 6px!important;margin:0 0 20px!important}
html[data-nsl-theme] .nsk-post .post-title h1{font-size:var(--nsl-font-post-title)!important;font-weight:600;line-height:1.5;letter-spacing:-.2px;margin:0 0 16px!important;padding:0;overflow-wrap:anywhere}
html[data-nsl-theme] .nsk-post .post-title-link{color:var(--nsl-text)!important}
html[data-nsl-theme] .nsk-content-meta-info{display:flex;gap:10px;align-items:center;min-width:0;position:relative}
html[data-nsl-theme] .nsk-content-meta-info .avatar-normal{display:block;width:34px!important;height:34px!important;border-radius:7px!important;box-shadow:none!important}
html[data-nsl-theme] .author-info{display:flex;flex-wrap:wrap;align-items:center;gap:5px 7px;line-height:1.6}
html[data-nsl-theme] .author-info .author-name{font-size:13px;font-weight:600;color:var(--nsl-text)!important}
html[data-nsl-theme] .author-info .is-poster{display:inline-flex;align-items:center;font-size:11px;line-height:14px;padding:1px 5px;border:1px solid #a7cfc3;border-radius:3px;color:#236b55;background:#e2f1eb}
html[data-nsl-theme="dark"] .author-info .is-poster{color:#a5d7bf;background:#263e35;border-color:#507665}
html[data-nsl-theme] .content-info,html[data-nsl-theme] .floor-link,html[data-nsl-theme] .comment-menu{color:var(--nsl-muted)!important;font-size:12px}
html[data-nsl-theme] .floor-link-wrapper{margin-left:auto;flex-shrink:0;position:static;display:flex;align-items:center;gap:6px}
html[data-nsl-theme] .post-content{color:var(--nsl-text)!important;font-size:var(--nsl-font-body)!important;line-height:1.68!important;overflow-wrap:break-word;margin:18px 0}
html[data-nsl-theme] .post-content p{margin:0 0 10px}
html[data-nsl-theme] .post-content p:last-child{margin-bottom:0}
html[data-nsl-theme] .post-content a{color:var(--nsl-accent)!important}
html[data-nsl-theme] .post-content img:not(.sticker){max-width:100%;height:auto;border-radius:6px;box-shadow:none}
html[data-nsl-theme] .post-content :not(pre)>code{font-size:.86em;background:var(--nsl-soft);color:var(--nsl-secondary);border:0;border-radius:4px;padding:2px 5px;font-family:var(--nsl-font-mono)}
html[data-nsl-theme] .post-content pre{max-width:100%;overflow:auto;background:var(--nsl-soft)!important;color:var(--nsl-text)!important;border:0;border-radius:6px;padding:16px;font-size:12.5px;line-height:1.75;box-sizing:border-box}
html[data-nsl-theme] .post-content pre code{border:0;background:transparent!important;color:inherit}
html[data-nsl-theme] .post-content blockquote{margin:16px 0;padding:10px 16px;border-left:3px solid var(--nsl-line);background:var(--nsl-soft)!important;color:var(--nsl-secondary)!important;border-radius:0 6px 6px 0}
html[data-nsl-theme] .post-content table{max-width:100%;display:block;overflow:auto;background:var(--nsl-surface);border-color:var(--nsl-line)}
html[data-nsl-theme] .comment-menu{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0;padding:4px 0}
html[data-nsl-theme] .nsk-post>.content-item>.comment-menu{border-top:1px solid var(--nsl-line);margin:8px -24px 0;padding:6px 16px 6px 24px;gap:12px}
html[data-nsl-theme] .comment-menu .menu-item{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:4px 8px;border-radius:5px;background:transparent;color:inherit;border:0;box-shadow:none}
html[data-nsl-theme] .comment-menu .menu-item:hover{color:var(--nsl-text)}

/* 评论区卡片（紧凑高密度排版） */
html[data-nsl-theme] .comment-container{margin:16px 0!important;padding:0!important;overflow:visible}
html[data-nsl-theme] .comment-container ul.comments{background:transparent!important;box-shadow:none!important;border:0!important;border-radius:0!important;margin:0!important;padding:0!important}
html[data-nsl-theme] .comment-container ul.comments>.content-item{background:transparent!important;box-shadow:none!important;border:0!important;border-bottom:1px solid var(--nsl-line)!important;padding:12px 20px 10px!important;margin:0!important;border-radius:0!important;position:relative}
html[data-nsl-theme] .comment-container ul.comments>.content-item:last-child{border-bottom:0!important}
html[data-nsl-theme] .comments .content-item>.post-content{margin:8px 0 2px!important;font-size:var(--nsl-font-comment)!important;line-height:1.58!important}
html[data-nsl-theme] .comments .content-item>.post-content p{margin:0 0 6px}
html[data-nsl-theme] .comments .content-item>.post-content p:last-child{margin-bottom:0}
html[data-nsl-theme] .comments .content-item>.comment-menu{justify-content:flex-end;margin:2px -6px 0 0!important;padding:0!important;gap:2px!important;min-height:0!important;line-height:1.2}
html[data-nsl-theme] .comments .content-item>.comment-menu .menu-item{padding:2px 6px!important;min-height:22px!important;font-size:11.5px!important;gap:4px!important;cursor:pointer;text-decoration:none}
html[data-nsl-theme] .comments .content-item>.comment-menu .menu-item svg{width:13px;height:13px}
html[data-nsl-theme] .nsl-cross-menu .menu-item{border:0;font:inherit;line-height:1.2}
html[data-nsl-theme] .nsl-cross-menu .menu-item:hover{background:var(--nsl-soft);color:var(--nsl-text)}

/* 编辑器（像素级复刻 NodeSeek Flow，修复发布按钮裁切） */
html[data-nsl-theme] .md-editor{--nsl-ed-border:color-mix(in srgb,var(--nsl-line) 75%,var(--nsl-surface));margin:20px 0!important;padding-top:12px;background:var(--nsl-surface)!important;box-shadow:var(--nsl-shadow)!important;border:0!important;border-radius:10px!important;overflow:visible!important}
html[data-nsl-theme] .md-editor #editor-body{background:var(--nsl-surface)!important;border-radius:10px}
html[data-nsl-theme] .md-editor .tab-select{padding:0 20px!important;gap:6px;min-height:36px;height:auto!important;flex-wrap:wrap;border-bottom:0!important;background:var(--nsl-surface)!important;color:var(--nsl-muted)!important;border-radius:10px 10px 0 0}
html[data-nsl-theme] .md-editor .tab-select>div:first-child{gap:22px}
html[data-nsl-theme] .md-editor .tab-option{box-sizing:border-box;position:relative;display:inline-flex!important;align-items:center;min-width:36px;height:36px;line-height:1.5;padding:0 2px!important;color:var(--nsl-muted)!important;font-size:13px!important;border-bottom:0!important}
html[data-nsl-theme] .md-editor .tab-option[style*="solid"]{color:var(--nsl-text)!important;font-weight:600}
html[data-nsl-theme] .md-editor .tab-option[style*="solid"]::after{content:"";position:absolute;width:2em;height:2px;left:50%;bottom:0;transform:translateX(-50%);border-radius:1px;background:var(--nsl-text)}
html[data-nsl-theme] .md-editor .tab-select>div:nth-child(2){font-size:11px;color:var(--nsl-muted);white-space:nowrap}
html[data-nsl-theme] .md-editor .editor-top-button{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:6px;padding:0;background:transparent;color:var(--nsl-muted)}
html[data-nsl-theme] .md-editor .editor-top-button:hover{background:var(--nsl-soft)!important;color:var(--nsl-text)}
html[data-nsl-theme] .md-editor .mde-toolbar{padding:4px 16px!important;height:auto!important;min-height:36px;gap:2px;justify-content:flex-start;flex-wrap:wrap;border:0!important;background:var(--nsl-surface)!important}
html[data-nsl-theme] .md-editor .mde-toolbar .toolbar-item{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;margin:0;border-radius:4px;color:var(--nsl-secondary)!important}
html[data-nsl-theme] .md-editor .mde-toolbar .toolbar-item:hover{background:var(--nsl-soft)!important;color:var(--nsl-text)!important}
html[data-nsl-theme] .md-editor .mde-toolbar .sep{border-color:var(--nsl-line)!important}
html[data-nsl-theme] .md-editor .nsl-nodeimage-btn{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 8px;margin-left:2px;border-radius:4px;font-size:12px;line-height:1;font-weight:500;color:var(--nsl-secondary)!important;text-decoration:none!important;white-space:nowrap;cursor:pointer;transition:background .15s,color .15s}
html[data-nsl-theme] .md-editor .nsl-nodeimage-btn:hover{background:var(--nsl-soft)!important;color:var(--nsl-text)!important}
html[data-nsl-theme] .md-editor .nsl-nodeimage-btn svg{width:14px;height:14px;flex-shrink:0}
html[data-nsl-theme] .md-editor .topic-select .nsl-nodeimage-btn{margin-left:0;margin-right:auto}
html[data-nsl-theme] li.content-item.nsl-hash-target{box-shadow:inset 3px 0 0 var(--nsl-accent, #2563eb);background:color-mix(in srgb,var(--nsl-soft) 72%,var(--nsl-surface))!important;transition:background .4s ease,box-shadow .4s ease}
html[data-nsl-theme] .md-editor .content-area{padding:6px 20px 8px!important;background:var(--nsl-surface)!important;border:0!important;box-sizing:border-box;min-width:0}
html[data-nsl-theme] .md-editor .CodeMirror{height:100%;border:1px solid var(--nsl-ed-border)!important;border-radius:8px!important;background:var(--nsl-surface)!important;color:var(--nsl-text)!important;box-sizing:border-box;font:14px/1.7 var(--nsl-font-sans)!important;outline:0;box-shadow:none!important}
html[data-nsl-theme] .md-editor .CodeMirror-lines{padding:14px 0}
html[data-nsl-theme] .md-editor pre.CodeMirror-line{padding:0 12px}
html[data-nsl-theme] .md-editor .CodeMirror-gutters{background:var(--nsl-surface)!important;border-color:color-mix(in srgb,var(--nsl-line) 35%,var(--nsl-surface))!important}
html[data-nsl-theme] .md-editor .CodeMirror-linenumber{padding-right:8px;color:var(--nsl-muted)!important}
html[data-nsl-theme] .md-editor .CodeMirror-placeholder{color:var(--nsl-muted)!important;opacity:.75}
html[data-nsl-theme] .md-editor .CodeMirror-cursor{border-left-color:var(--nsl-text)!important}
html[data-nsl-theme] .md-editor .expression{height:auto!important;min-height:36px;padding:6px 20px!important;flex-wrap:wrap;gap:4px;background:transparent!important;color:var(--nsl-muted)!important;border:0!important;font-size:12px}
html[data-nsl-theme] .md-editor .expression .exp-item{padding:2px 6px;border-radius:4px}
html[data-nsl-theme] .md-editor .topic-select,html[data-nsl-theme] .md-editor .submit-wrapper,html[data-nsl-theme] #editor .submit-wrapper{height:auto!important;padding:8px 20px 14px!important;background:transparent!important;border:0!important;border-radius:0 0 10px 10px;display:flex;align-items:center;justify-content:flex-end;gap:12px;box-sizing:border-box}
html[data-nsl-theme] .md-editor .btn,html[data-nsl-theme] .md-editor .button-3,html[data-nsl-theme] .md-editor .submit{font-size:13px!important;font-weight:500!important;line-height:1.5!important;height:auto!important;min-height:36px!important;padding:7px 18px!important;border:0!important;border-radius:6px!important;box-shadow:none!important;background:var(--nsl-text)!important;color:var(--nsl-surface)!important;cursor:pointer}
html[data-nsl-theme] .md-editor .btn:hover,html[data-nsl-theme] .md-editor .submit:hover{opacity:.88}
/* 悬浮回复框（复刻 NodeSeek Flow replyDock，零 :has()） */
html[data-nsl-theme][data-nsl-page="post"] .nsl-dock-cancel{margin-left:auto;flex-shrink:0;min-height:28px;padding:4px 9px;white-space:nowrap;border:0;border-radius:5px;background:transparent;color:var(--nsl-muted);font:12px/1.5 var(--nsl-font-sans);cursor:pointer}
html[data-nsl-theme][data-nsl-page="post"] .nsl-dock-cancel:hover{background:var(--nsl-soft);color:var(--nsl-text)}
html[data-nsl-theme][data-nsl-page="post"] .nsl-dock-cancel:focus-visible{outline:2px solid var(--nsl-muted)}
html[data-nsl-theme][data-nsl-page="post"] .nsl-reply-dock{margin:12px 0 0!important;border:1px solid var(--nsl-line)!important;border-radius:10px!important;background:var(--nsl-surface)!important;overflow:auto!important;box-sizing:border-box}
html[data-nsl-theme][data-nsl-page="post"] .nsl-reply-dock>.md-editor{margin:0!important;box-shadow:none!important}
html[data-nsl-theme][data-nsl-page="post"] .nsl-reply-dock .content-area{height:146px!important;min-height:100px}
html[data-nsl-theme][data-nsl-page="post"] .nsl-reply-dock #cm-editor-wrapper{height:128px!important;min-height:0}
html[data-nsl-theme][data-nsl-page="post"] .nsl-reply-dock .CodeMirror{height:100%!important;min-height:0}
html[data-nsl-theme][data-nsl-page="post"] .nsl-dock-floating{position:fixed!important;left:var(--nsl-dock-left);width:var(--nsl-dock-width);bottom:12px;max-height:48dvh;z-index:40;margin:0!important;box-shadow:0 8px 32px rgb(0 0 0 / 16%)!important}
html[data-nsl-theme="dark"][data-nsl-page="post"] .nsl-dock-floating{box-shadow:0 8px 32px rgb(0 0 0 / 42%)!important}

/* 侧栏 */
html[data-nsl-theme] #nsk-right-panel-container>.nsk-panel,html[data-nsl-theme] #nsk-right-panel-container>.user-card{padding:16px!important;margin:0 0 18px!important;box-sizing:border-box}
html[data-nsl-theme] #nsk-right-panel-container .nsk-panel h4{margin:0 0 12px;padding:0 0 10px;border-bottom:1px solid var(--nsl-line);font-size:13px;color:var(--nsl-text);background:transparent}
html[data-nsl-theme] .user-card .user-stat{background:var(--nsl-soft)!important;color:var(--nsl-muted)!important;box-shadow:none!important;border:0!important;border-radius:6px;padding:10px!important}
html[data-nsl-theme] #nsk-right-panel-container .new-discussion{background:var(--nsl-surface)!important;color:var(--nsl-text)!important;border:0!important;box-shadow:var(--nsl-shadow)!important;border-radius:10px!important;min-height:40px;line-height:40px;width:100%;font-size:14px;font-weight:500;margin:0 0 18px}

/* 个人主页（/space/）概况与列表优化 */
html[data-nsl-theme][data-nsl-page="profile"] .head-container{display:flex!important;align-items:center!important;gap:16px!important;min-height:0!important;height:auto!important;padding:18px 24px!important;margin-bottom:14px!important;background:var(--nsl-surface)!important;border:1px solid var(--nsl-line)!important;border-radius:12px!important;box-shadow:var(--nsl-shadow)!important;box-sizing:border-box}
html[data-nsl-theme][data-nsl-page="profile"] .head-container>.avatar{width:56px!important;height:56px!important;max-width:56px!important;border-radius:12px!important;flex-shrink:0!important}
html[data-nsl-theme][data-nsl-page="profile"] .head-container .word{padding:0!important;flex:1!important;min-width:0!important}
html[data-nsl-theme][data-nsl-page="profile"] .head-container .username{font-size:20px!important;font-weight:700!important;line-height:1.4!important;margin:0!important;color:var(--nsl-text)!important;overflow-wrap:anywhere}
html[data-nsl-theme][data-nsl-page="profile"] .head-container p{font-size:13px!important;line-height:1.6!important;color:var(--nsl-muted)!important;margin:4px 0 0!important;overflow-wrap:anywhere}
html[data-nsl-theme][data-nsl-page="profile"] .selector{display:flex!important;flex-wrap:wrap!important;gap:0 16px!important;padding:0 24px 20px!important;margin:0 0 16px!important;background:var(--nsl-surface)!important;border:1px solid var(--nsl-line)!important;border-radius:12px!important;box-shadow:var(--nsl-shadow)!important;color:var(--nsl-text)!important;box-sizing:border-box}
html[data-nsl-theme][data-nsl-page="profile"] .selector>.select-item{position:relative!important;display:inline-flex!important;align-items:center!important;min-height:44px!important;padding:0 4px!important;margin:0!important;font-size:14px!important;color:var(--nsl-muted)!important;background:transparent!important;border:0!important;text-decoration:none!important}
html[data-nsl-theme][data-nsl-page="profile"] .selector>.select-item:hover,html[data-nsl-theme][data-nsl-page="profile"] .selector>.select-item.router-link-active{color:var(--nsl-text)!important}
html[data-nsl-theme][data-nsl-page="profile"] .selector>.select-item.router-link-active{font-weight:600!important}
html[data-nsl-theme][data-nsl-page="profile"] .selector>.select-item.router-link-active::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:var(--nsl-text)}
html[data-nsl-theme][data-nsl-page="profile"] .selector>.hr{flex:0 0 calc(100% + 48px)!important;width:calc(100% + 48px)!important;margin:0 -24px!important;border:0!important;border-top:1px solid var(--nsl-line)!important}
html[data-nsl-theme][data-nsl-page="profile"] .selector>div:not(.hr){flex:0 0 100%!important;width:100%!important;min-width:0!important}
html[data-nsl-theme][data-nsl-page="profile"] .selector .card-block{display:grid!important;grid-template-columns:repeat(6,minmax(0,1fr))!important;column-gap:0!important;row-gap:8px!important;margin:16px 0 0!important;padding:0!important;background:transparent!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item{position:relative!important;display:flex!important;flex-direction:row!important;align-items:center!important;width:auto!important;height:auto!important;margin:0!important;box-sizing:border-box!important;text-decoration:none!important;transition:border-color .15s,background .15s!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block a.card-item>div{display:contents!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1),html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2){grid-column:span 3!important;justify-content:flex-start!important;min-height:54px!important;padding:10px 20px!important;border-radius:10px!important;overflow:hidden!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1){margin-right:5px!important;background:linear-gradient(135deg,#eff6ff 0%,#f8fbff 100%)!important;border:1px solid #bfdbfe!important;--nsl-hero:#2563eb}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2){margin-left:5px!important;background:linear-gradient(135deg,#fffbeb 0%,#fffdf5 100%)!important;border:1px solid #fde68a!important;--nsl-hero:#d97706}
html[data-nsl-theme="dark"][data-nsl-page="profile"] .card-block .card-item:nth-child(1){background:linear-gradient(135deg,rgba(59,130,246,.16) 0%,rgba(59,130,246,.06) 100%)!important;border-color:rgba(96,165,250,.32)!important;--nsl-hero:#60a5fa}
html[data-nsl-theme="dark"][data-nsl-page="profile"] .card-block .card-item:nth-child(2){background:linear-gradient(135deg,rgba(245,158,11,.16) 0%,rgba(245,158,11,.06) 100%)!important;border-color:rgba(251,191,36,.32)!important;--nsl-hero:#fbbf24}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1)::before,html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2)::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--nsl-hero)}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1) svg,html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2) svg{width:19px!important;height:19px!important;color:var(--nsl-hero)!important;margin:0 9px 0 0!important;flex-shrink:0!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1) .name,html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2) .name{margin:0 auto 0 0!important;font-size:13px!important;font-weight:600!important;color:var(--nsl-hero)!important;opacity:.9!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1) .value,html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2) .value{margin:0!important;font-size:24px!important;font-weight:800!important;line-height:1!important;letter-spacing:-.4px!important;font-variant-numeric:tabular-nums!important;color:var(--nsl-hero)!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2) .value::before{content:"Lv.";font-size:14px;font-weight:700;margin-right:1px;opacity:.85}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(3),html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(4),html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(5){grid-column:span 2!important;justify-content:center!important;gap:6px!important;min-height:38px!important;padding:6px 12px!important;background:var(--nsl-soft)!important;border-top:1px solid var(--nsl-line)!important;border-bottom:1px solid var(--nsl-line)!important;border-left:0!important;border-right:1px solid var(--nsl-line)!important;border-radius:0!important;color:var(--nsl-text)!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(3){border-left:1px solid var(--nsl-line)!important;border-radius:9px 0 0 9px!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(5){border-right:1px solid var(--nsl-line)!important;border-radius:0 9px 9px 0!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(n+3) svg{width:14px!important;height:14px!important;margin:0!important;color:var(--nsl-muted)!important;opacity:.82!important;flex-shrink:0!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(3) svg{color:#ea580c!important}
html[data-nsl-theme="dark"][data-nsl-page="profile"] .card-block .card-item:nth-child(3) svg{color:#fb923c!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(n+3) .name{font-size:12px!important;font-weight:500!important;color:var(--nsl-muted)!important;margin:0!important;white-space:nowrap}
html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(n+3) .value{font-size:14.5px!important;font-weight:700!important;line-height:1!important;color:var(--nsl-text)!important;font-variant-numeric:tabular-nums!important;margin:0!important;white-space:nowrap}
html[data-nsl-theme][data-nsl-page="profile"] .card-block a.card-item:hover{background:color-mix(in srgb,var(--nsl-soft) 65%,var(--nsl-line))!important}
html[data-nsl-theme][data-nsl-page="profile"] .card-block a.card-item .value::after{content:" ↗";font-size:10.5px;font-weight:500;opacity:.48}
html[data-nsl-theme][data-nsl-page="profile"] .selector .readme{margin:16px 0 0!important;padding:14px 0 0!important;border:0!important;border-top:1px solid var(--nsl-line)!important;background:transparent!important;color:var(--nsl-text)!important}
html[data-nsl-theme][data-nsl-page="profile"] .selector .discussion-wrapper{margin:0!important;padding:0!important;border:0!important;background:transparent!important}
html[data-nsl-theme][data-nsl-page="profile"] .discussion-wrapper .discussion-item{display:flex;align-items:center;gap:12px;min-height:42px;padding:6px 0;border:0;border-bottom:1px solid var(--nsl-line);color:var(--nsl-text)}
html[data-nsl-theme][data-nsl-page="profile"] .discussion-wrapper .discussion-item:last-child{border-bottom:0}
html[data-nsl-theme][data-nsl-page="profile"] .discussion-wrapper .discussion-item>a{color:var(--nsl-text);font-weight:500}

/* 响应式 */
@media(max-width:900px){html[data-nsl-theme] #nsk-body{grid-template-columns:minmax(0,1fr);gap:16px}html[data-nsl-theme] #nsk-right-panel-container{width:100%}}
@media(max-width:600px){html[data-nsl-theme] #nsk-frame{padding:0 12px}html[data-nsl-theme] #nsk-head{width:calc(100% - 24px)}html[data-nsl-theme] .nsk-post{padding:16px!important}html[data-nsl-theme][data-nsl-page="profile"] .selector{padding:0 14px 16px!important}html[data-nsl-theme][data-nsl-page="profile"] .selector>.hr{flex:0 0 calc(100% + 28px)!important;width:calc(100% + 28px)!important;margin:0 -14px!important}html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(1),html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(2){padding:10px 12px!important}html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(n+3){flex-direction:column!important;gap:2px!important;padding:7px 4px!important}html[data-nsl-theme][data-nsl-page="profile"] .card-block .card-item:nth-child(n+3) svg{display:none!important}}

/* 广告与签名控制 */
html[data-nsl-hide-ads="1"] #promotion-container,html[data-nsl-hide-ads="1"] .promotation-item{display:none!important}
html[data-nsl-hide-sig="1"] .signature{display:none!important}
/* 老旧设备 NQ 测评贴终端块渲染隔离 */
html[data-nsl-page="post"] .post-content .terminal-container{contain:layout style;overflow-wrap:normal;font-size:initial;line-height:normal}
/* 轻量楼中楼（紧凑布局） */
.nsl-replies{list-style:none!important;margin:6px 0 2px 16px!important;padding:2px 0 2px 10px!important;border-left:2px solid var(--nsl-reply-line);background:var(--nsl-reply-bg);border-radius:0 6px 6px 0}
.nsl-replies .nsl-replies .nsl-replies .nsl-replies{margin-left:6px!important;padding-left:8px!important}
.nsl-replies>.content-item{padding:8px 12px 6px!important;margin:0!important;border:0!important;border-bottom:1px solid var(--nsl-line)!important;background:transparent!important;box-shadow:none!important}
.nsl-replies>.content-item:last-child{border-bottom:0!important}
.nsl-replies>.content-item .nsk-content-meta-info .avatar-normal{width:28px!important;height:28px!important;border-radius:5px!important}
.nsl-replies>.content-item>.post-content{margin:6px 0 0!important}
/* 折叠长回复 */
.nsl-collapsed{max-height:260px!important;overflow:hidden!important;position:relative}
.nsl-collapsed::after{content:"";position:absolute;left:0;right:0;bottom:0;height:64px;background:linear-gradient(transparent,var(--nsl-surface));pointer-events:none}
.nsl-replies .nsl-collapsed::after{background:linear-gradient(transparent,var(--nsl-reply-bg))}
.nsl-fold-btn{display:block;margin:6px auto 0;padding:3px 14px;border:1px solid var(--nsl-line);border-radius:14px;background:var(--nsl-soft);color:var(--nsl-muted);font-size:12px;cursor:pointer}
.nsl-fold-btn:hover{color:var(--nsl-text)}
/* 自动翻页状态 & 全帖楼中楼控制栏 */
.nsl-pager-bar{text-align:center;padding:12px;color:var(--nsl-muted);font-size:13px}
.nsl-thread-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 8px;padding:6px 12px;border-radius:8px;background:var(--nsl-soft);color:var(--nsl-muted);font-size:12px;line-height:1.5}
.nsl-thread-bar-actions{display:inline-flex;align-items:center;gap:6px;flex-shrink:0}
.nsl-thread-btn{border:1px solid var(--nsl-line);border-radius:6px;background:var(--nsl-surface);color:var(--nsl-text);font-size:12px;line-height:1.4;padding:3px 10px;cursor:pointer;white-space:nowrap}
.nsl-thread-btn:hover{border-color:var(--nsl-muted);background:var(--nsl-soft)}
.nsl-thread-btn:disabled{opacity:.55;cursor:default}
html[data-nsl-merged="1"][data-nsl-page="post"] .nsk-pager{display:none!important}
/* 等级徽章（像素级复刻 NodeSeek Flow Lv0~Lv6 双段分色）与用户标签 */
.nsl-lvl{display:inline-flex;align-items:center;vertical-align:middle;margin-left:5px;white-space:nowrap;font-variant-numeric:tabular-nums;line-height:1;cursor:default}
.nsl-lvl-val{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:17px;padding:0 5px;border:1px solid var(--nsl-lv-line,#e1e5eb);border-radius:3px;background:var(--nsl-lv-bg,#f3f4f6);color:var(--nsl-lv-fg,#657080);box-shadow:var(--nsl-lv-sh,none);font-size:11px;font-weight:var(--nsl-lv-fw,600);box-sizing:border-box}
.nsl-lvl[data-days="1"] .nsl-lvl-val{border-radius:3px 0 0 3px}
.nsl-lvl-days{display:inline-flex;align-items:center;justify-content:center;height:17px;padding:0 5px;border:1px solid #c9d1db;border-left:0;border-radius:0 3px 3px 0;background:#e9edf2;color:#3f4b5b;font-size:11px;font-weight:500;box-sizing:border-box}
html[data-nsl-theme="dark"] .nsl-lvl-days{background:#353f4b;color:#d7dee8;border-color:#586575}
.nsl-lvl[data-lv="0"]{--nsl-lv-fg:#657080;--nsl-lv-bg:#f3f4f6;--nsl-lv-line:#e1e5eb}
.nsl-lvl[data-lv="1"]{--nsl-lv-fg:#465f79;--nsl-lv-bg:#e6edf4;--nsl-lv-line:#c8d4e1}
.nsl-lvl[data-lv="2"]{--nsl-lv-fg:#3c6592;--nsl-lv-bg:#edf5ff;--nsl-lv-line:#c9daee}
.nsl-lvl[data-lv="3"]{--nsl-lv-fg:#69534e;--nsl-lv-bg:#eee5e2;--nsl-lv-line:#dacbc6}
.nsl-lvl[data-lv="4"]{--nsl-lv-fg:#78351e;--nsl-lv-bg:linear-gradient(180deg,#f5c6ac,#edb18d);--nsl-lv-line:#c98660;--nsl-lv-sh:inset 0 1px 0 rgb(255 244 231 / 38%)}
.nsl-lvl[data-lv="5"]{--nsl-lv-fg:#321047;--nsl-lv-bg:linear-gradient(135deg,#dec1f2,#c398df);--nsl-lv-line:#9161b5;--nsl-lv-sh:inset 0 1px 0 rgb(255 241 255 / 72%),0 0 4px rgb(137 77 184 / 15%);--nsl-lv-fw:700}
.nsl-lvl[data-lv="6"]{--nsl-lv-fg:#f6d48e;--nsl-lv-bg:linear-gradient(135deg,#35363c,#202228);--nsl-lv-line:#b49353;--nsl-lv-sh:inset 0 1px 0 rgb(255 255 255 / 18%);--nsl-lv-fw:700}
.nsl-op-stats{display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;margin-left:8px;padding:1px 8px;border-radius:4px;background:var(--nsl-soft);color:var(--nsl-muted);font-size:11px;line-height:1.6;font-variant-numeric:tabular-nums}
.nsl-op-stats b{color:var(--nsl-secondary);font-weight:600}
.nsl-tag-wrap{display:inline-flex;align-items:center;gap:4px;margin-left:4px;vertical-align:middle}
.nsl-tag{display:inline-block;padding:0 6px;border-radius:4px;font-size:11px;line-height:18px;background:#e0f2fe;color:#0369a1;cursor:pointer}
html[data-nsl-theme="dark"] .nsl-tag{background:#1e3a5f;color:#93c5fd}
.nsl-tag-add{border:0;background:transparent;color:var(--nsl-muted);font-size:11px;cursor:pointer;padding:0 3px;opacity:.55}
.nsl-tag-add:hover{opacity:1;color:var(--nsl-accent)}
/* 侧栏热榜 */
.nsl-hot{margin-bottom:18px;padding:14px 16px;background:var(--nsl-surface);border:0;border-radius:10px;box-shadow:var(--nsl-shadow);color:var(--nsl-text);font-size:13px}
.nsl-hot-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--nsl-line)}
.nsl-hot-head h4{margin:0;font-size:13px;font-weight:600}
.nsl-hot-tabs{display:flex;gap:4px}
.nsl-hot-tabs button{border:0;background:transparent;color:var(--nsl-muted);font-size:12px;padding:2px 7px;border-radius:5px;cursor:pointer}
.nsl-hot-tabs button[aria-selected="true"]{background:var(--nsl-soft);color:var(--nsl-text);font-weight:600}
.nsl-hot-list{list-style:none;margin:0;padding:0}
.nsl-hot-list li{display:flex;gap:7px;padding:6px 0;border-bottom:1px solid var(--nsl-line);line-height:1.45}
.nsl-hot-list li:last-child{border-bottom:0;padding-bottom:0}
.nsl-hot-rank{flex:0 0 18px;text-align:center;font-weight:600;color:var(--nsl-muted);font-size:12px}
.nsl-hot-list li:nth-child(-n+3) .nsl-hot-rank{color:#ef4444}
.nsl-hot-list a{color:var(--nsl-text)!important;text-decoration:none;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.nsl-hot-list a:hover{color:var(--nsl-accent)!important;text-decoration:underline}
/* 私信增强 */
.nsl-pm-bar{display:flex;align-items:center;gap:8px;padding:6px 0;font-size:12px;flex-wrap:wrap}
.nsl-pm-btn{padding:3px 10px;border:1px solid var(--nsl-line);border-radius:6px;background:var(--nsl-soft);color:var(--nsl-text);cursor:pointer;font-size:12px}
.nsl-pm-preview{padding:10px 12px;margin:6px 0;border:1px solid var(--nsl-line);border-radius:8px;background:var(--nsl-surface);min-height:48px;font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word}
.nsl-pm-stickers{display:grid;grid-template-columns:repeat(auto-fill,minmax(42px,1fr));gap:6px;max-height:180px;overflow:auto;padding:8px;margin:4px 0 8px;border:1px solid var(--nsl-line);border-radius:8px;background:var(--nsl-surface)}
.nsl-pm-stickers button{border:0;background:transparent;padding:3px;border-radius:6px;cursor:pointer}
.nsl-pm-stickers button:hover{background:var(--nsl-soft)}
.nsl-pm-stickers img{width:34px;height:34px;object-fit:contain;display:block;margin:auto}
/* 设置弹窗 */
dialog.nsl-dialog{width:min(480px,calc(100vw - 24px));max-height:85vh;padding:0;border:1px solid var(--nsl-line);border-radius:12px;background:var(--nsl-surface);color:var(--nsl-text);box-shadow:0 20px 60px rgba(0,0,0,.35);font:14px/1.5 var(--nsl-font-sans);overflow:hidden}
dialog.nsl-dialog::backdrop{background:rgba(0,0,0,.45)}
.nsl-dlg-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--nsl-line)}
.nsl-dlg-head h3{margin:0;font-size:16px}
.nsl-dlg-close{border:0;background:transparent;color:var(--nsl-muted);font-size:18px;cursor:pointer;padding:2px 8px}
.nsl-dlg-body{padding:14px 18px;overflow-y:auto;max-height:calc(85vh - 58px)}
.nsl-sec{margin-bottom:14px}
.nsl-sec h4{margin:0 0 8px;font-size:12px;color:var(--nsl-muted);text-transform:uppercase;letter-spacing:.04em}
.nsl-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--nsl-line)}
.nsl-row:last-child{border-bottom:0}
.nsl-row small{display:block;color:var(--nsl-muted);font-size:12px}
.nsl-row select{padding:4px 8px;border:1px solid var(--nsl-line);border-radius:6px;background:var(--nsl-soft);color:var(--nsl-text)}
.nsl-row textarea{width:100%;min-height:60px;margin-top:6px;padding:6px 8px;border:1px solid var(--nsl-line);border-radius:6px;background:var(--nsl-soft);color:var(--nsl-text);font:12px/1.5 var(--nsl-font-mono);box-sizing:border-box}
.nsl-toast{position:fixed;right:18px;bottom:18px;z-index:2147483000;padding:8px 14px;border-radius:8px;background:#1e293b;color:#fff;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.25)}
`;

  function injectCss() {
    if (document.getElementById('nsl-style')) return true;
    try {
      if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(LITE_CSS);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        return true;
      }
    } catch {}
    try {
      if (typeof GM_addStyle === 'function' && (document.head || document.documentElement)) {
        const node = GM_addStyle(LITE_CSS);
        if (node) node.id = 'nsl-style';
        return true;
      }
    } catch {}
    const host = document.head || document.documentElement;
    if (!host) return false;
    const s = document.createElement('style');
    s.id = 'nsl-style';
    s.textContent = LITE_CSS;
    host.appendChild(s);
    return true;
  }

  let cssReady = injectCss();
  if (document.documentElement) {
    applyRootAttrs();
  } else {
    // document-start 时 <html> 尚未创建：捕获它出现的第一刻立刻设属性并断开观察，避免 DOMContentLoaded 二次全页重排
    const earlyObs = new MutationObserver(() => {
      if (document.documentElement) {
        earlyObs.disconnect();
        applyRootAttrs();
        if (!cssReady) cssReady = injectCss();
      }
    });
    earlyObs.observe(document, { childList: true });
  }
  darkMedia.addEventListener('change', () => { if (cfg.theme === 'system') applyRootAttrs(); });

  function toast(msg, ms = 2600) {
    if (!document.body) return;
    const el = document.createElement('div');
    el.className = 'nsl-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  /* ===================== 3. 外链直达 & 清理 AFF ===================== */
  function cleanExternalUrl(rawHref) {
    let url;
    try { url = new URL(rawHref, location.origin); } catch { return null; }

    let changed = false;
    // 1) 跳过站内 /jump?to=... 中转
    if (cfg.directLinks && (url.hostname === 'nodeseek.com' || url.hostname === 'www.nodeseek.com') && url.pathname === '/jump') {
      const to = url.searchParams.get('to');
      if (to) {
        try {
          const target = new URL(to);
          if (target.protocol === 'http:' || target.protocol === 'https:') {
            url = target;
            changed = true;
          }
        } catch {}
      }
    }

    // 2) 清理外链 AFF 推广参数
    if (cfg.cleanAff && url.origin !== location.origin && (url.protocol === 'http:' || url.protocol === 'https:')) {
      const host = url.hostname.toLowerCase();
      const whitelisted = cfg.affWhitelist.some((h) => h === host || host.endsWith('.' + h));
      if (!whitelisted) {
        const toDel = [];
        for (const [k] of url.searchParams) {
          if (AFF_PARAMS.has(k.toLowerCase())) toDel.push(k);
        }
        if (toDel.length) {
          toDel.forEach((k) => url.searchParams.delete(k));
          changed = true;
        }
      }
    }

    return changed ? url.href : null;
  }

  function processLinks(scope = document, reset = false) {
    const containers = scope instanceof Element && scope.matches('.post-content, .signature')
      ? [scope]
      : scope.querySelectorAll('.post-content, .signature');
    if (reset) {
      for (const box of containers) {
        for (const a of box.querySelectorAll('a[data-nsl-link-done]')) {
          if (a.dataset.nslOrigHref) {
            a.setAttribute('href', a.dataset.nslOrigHref);
            delete a.dataset.nslOrigHref;
          }
          delete a.dataset.nslLinkDone;
        }
      }
    }
    if (!cfg.directLinks && !cfg.cleanAff) return;
    for (const box of containers) {
      for (const a of box.querySelectorAll('a[href]')) {
        if (a.dataset.nslLinkDone === '1') continue;
        const orig = a.getAttribute('href');
        if (!orig || orig.startsWith('#')) continue;
        const next = cleanExternalUrl(orig);
        if (next && next !== orig) {
          a.dataset.nslOrigHref = orig;
          a.setAttribute('href', next);
          if (!a.target) a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        a.dataset.nslLinkDone = '1';
      }
    }
  }

  /* ===================== 4. 轻量楼中楼 + 跨页补全 + 自动翻页 + 折叠长回复 ===================== */
  function getPostId() {
    const m = location.pathname.match(/^\/post-(\d+)(?:-\d+)?\/?$/);
    return m ? m[1] : '';
  }

  function getFloorNum(li) {
    const fl = li.querySelector(':scope > .nsk-content-meta-info .floor-link, .floor-link');
    if (fl) {
      const n = Number(fl.textContent.trim().replace(/^#/, ''));
      if (Number.isInteger(n) && n > 0) return n;
    }
    const id = Number(li.id);
    return Number.isInteger(id) && id > 0 ? id : 0;
  }

  function getAuthorName(li) {
    const el = li.querySelector(':scope > .nsk-content-meta-info .author-name')
      || li.querySelector('.author-name');
    const name = (el?.textContent || '').trim();
    if (name) return name;
    return (li.querySelector(':scope > .nsk-content-meta-info .avatar-wrapper a[title]')?.getAttribute('title') || '').trim();
  }

  function extractTargetFloors(li, selfFloor, authorLastFloor, postId) {
    const body = li.querySelector(':scope > .post-content');
    if (!body) return [];
    const found = new Set();

    // 1) 识别本帖引用链接（#数字 或 /post-<postId>-<page>#数字）
    for (const a of body.querySelectorAll('a[href*="#"]')) {
      const href = (a.getAttribute('href') || '').trim();
      let f = 0;
      if (/^#\d+$/.test(href)) {
        f = Number(href.slice(1));
      } else {
        try {
          const u = new URL(href, location.origin);
          const pm = u.pathname.match(/^\/post-(\d+)(?:-\d+)?\/?$/);
          if (u.origin === location.origin && pm && (!postId || pm[1] === postId) && /^#\d+$/.test(u.hash)) {
            f = Number(u.hash.slice(1));
          }
        } catch {}
      }
      if (f > 0 && f < selfFloor) found.add(f);
    }

    // 2) 识别正文前部段落与引用块中的纯文本 #数字（如 "@xxx #3"、"#3 同意"）
    const headBlocks = [];
    for (const child of body.children) {
      if (child.tagName === 'P') headBlocks.push(child);
      else if (child.tagName === 'BLOCKQUOTE') {
        const bp = child.querySelector(':scope > p');
        if (bp) headBlocks.push(bp);
      }
      if (headBlocks.length >= 3) break;
    }
    for (const blk of headBlocks) {
      const t = (blk.textContent || '').trimStart();
      // 匹配开头的 "@用户 #数字" 或 "#数字"
      const m = t.match(/^(?:@[^\s@:：,，。!！?？]{1,32}\s+)?(#\d+(?:\s+#\d+)*)(?=[\s,，。:：!！?？]|$)/);
      if (m) {
        for (const tok of m[1].matchAll(/#(\d+)/g)) {
          const f = Number(tok[1]);
          if (f > 0 && f < selfFloor) found.add(f);
        }
      }
    }

    // 3) 若仍未找到数字楼层，按正文开头 @用户名 匹配本帖最近同作者楼层
    if (!found.size && authorLastFloor) {
      const text = (body.textContent || '').trimStart();
      const at = text.match(/^@([^\s@:：,，。!！?？]{1,32})/);
      if (at) {
        const f = authorLastFloor.get(at[1].toLowerCase());
        if (f && f < selfFloor) found.add(f);
      }
    }

    return [...found].sort((a, b) => b - a);
  }

  function findParentFloor(li, seenFloors, authorLastFloor, postId) {
    const selfFloor = getFloorNum(li);
    if (!selfFloor) return 0;
    const candidates = extractTargetFloors(li, selfFloor, authorLastFloor, postId);
    for (const f of candidates) {
      if (seenFloors.has(f)) return f;
    }
    return 0;
  }

  let commentsObserver = null;
  let nestApplying = false;
  let nestDebounce = 0;
  let crossPageRunId = 0;
  let hashScrollUserInterrupted = false;
  let hashScrollListenersBound = false;
  let hashHighlightTimer = 0;

  function resetHashScrollState() {
    hashScrollUserInterrupted = false;
    if (hashScrollListenersBound) return;
    hashScrollListenersBound = true;
    const mark = () => { hashScrollUserInterrupted = true; };
    window.addEventListener('wheel', mark, { passive: true });
    window.addEventListener('touchstart', mark, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) mark();
    }, { passive: true });
  }

  function scrollToHashTarget() {
    if (hashScrollUserInterrupted) return;
    const m = location.hash.match(/^#(\d+)$/);
    if (!m) return;
    const target = document.getElementById(m[1]);
    if (!target || !target.matches('li.content-item')) return;
    requestAnimationFrame(() => {
      if (hashScrollUserInterrupted || !target.isConnected) return;
      target.scrollIntoView({ behavior: 'instant', block: 'center' });
      target.classList.add('nsl-hash-target');
      clearTimeout(hashHighlightTimer);
      hashHighlightTimer = setTimeout(() => target.classList.remove('nsl-hash-target'), 2200);
    });
  }

  function getEffectiveRootFloor(root) {
    if (root.dataset.nslParentContext !== '1') return getFloorNum(root);
    let minNative = Infinity;
    for (const child of root.querySelectorAll('li.content-item')) {
      if (child.dataset.nslParentContext === '1' || child.dataset.nslCrossPage === '1') continue;
      const cf = getFloorNum(child);
      if (cf > 0 && cf < minNative) minNative = cf;
    }
    return minNative < Infinity ? minNative : getFloorNum(root);
  }

  function applyNestedComments() {
    const ul = document.querySelector('ul.comments');
    if (!ul) return;

    nestApplying = true;
    try {
      // 关闭楼中楼时清理跨页借来的回复节点，避免污染原列表
      if (!cfg.nestedComments) {
        for (const cp of ul.querySelectorAll('li.content-item[data-nsl-cross-page="1"]')) cp.remove();
      }

      // 将所有评论按楼层号还原到顶层 ul.comments，保证幂等与开关即时生效
      const allItems = [...ul.querySelectorAll('li.content-item')];
      if (!allItems.length) return;
      allItems.sort((a, b) => getFloorNum(a) - getFloorNum(b));

      for (const box of ul.querySelectorAll('ul.nsl-replies')) box.remove();
      const frag = document.createDocumentFragment();
      for (const li of allItems) frag.appendChild(li);
      ul.appendChild(frag);

      if (!cfg.nestedComments) return;

      const postId = getPostId();
      const floorMap = new Map();
      const authorLastFloor = new Map();

      for (const li of allItems) {
        const f = getFloorNum(li);
        if (f > 0) floorMap.set(f, li);
        const parentFloor = findParentFloor(li, floorMap, authorLastFloor, postId);
        if (parentFloor) {
          const parentLi = floorMap.get(parentFloor);
          if (parentLi && !li.contains(parentLi)) {
            let sub = parentLi.querySelector(':scope > ul.nsl-replies');
            if (!sub) {
              sub = document.createElement('ul');
              sub.className = 'nsl-replies';
              parentLi.appendChild(sub);
            }
            sub.appendChild(li);
          }
        }
        const author = getAuthorName(li).toLowerCase();
        if (author && f > 0) authorLastFloor.set(author, f);
      }

      // 非全帖合并态下（例如通知跳转至第 N 页仅补全父楼层），按本页原生楼层顺序排列顶层根楼层，避免跨页借用父楼层打乱当前页顺序
      if (document.documentElement.dataset.nslMerged !== '1') {
        const topRoots = [...ul.children].filter((el) => el.matches('li.content-item'));
        if (topRoots.some((el) => el.dataset.nslParentContext === '1')) {
          topRoots.sort((a, b) => {
            const diff = getEffectiveRootFloor(a) - getEffectiveRootFloor(b);
            return diff !== 0 ? diff : getFloorNum(a) - getFloorNum(b);
          });
          const rootFrag = document.createDocumentFragment();
          for (const root of topRoots) rootFrag.appendChild(root);
          ul.appendChild(rootFrag);
        }
      }
    } finally {
      nestApplying = false;
    }

    scrollToHashTarget();

    // 监听后续动态插入的评论（如刚发完回复或分页追加），零轮询
    if (!commentsObserver) {
      commentsObserver = new MutationObserver((records) => {
        if (nestApplying || !cfg.nestedComments) return;
        const hasNewItem = records.some((r) =>
          [...r.addedNodes].some((n) => n.nodeType === 1 && n.matches?.('li.content-item'))
        );
        if (!hasNewItem) return;
        clearTimeout(nestDebounce);
        nestDebounce = setTimeout(() => {
          applyNestedComments();
          scheduleFoldComments();
        }, 120);
      });
    }
    commentsObserver.disconnect();
    commentsObserver.observe(ul, { childList: true });
  }

  // 全帖楼中楼（≤ 10 页自动限流 2 并发加载，> 10 页按需手动触发，兼顾完整度与老旧设备流畅度）
  const FULL_THREAD_AUTO_MAX = 10;
  const FULL_THREAD_CONCURRENCY = 2;

  function getMaxPostPage(postId, curPage = 1, doc = document) {
    let max = curPage;
    if (doc === document) {
      try {
        const cfgMax = Number(unsafeWindow.__config__?.postData?.postPageCount);
        if (Number.isInteger(cfgMax) && cfgMax > max) max = cfgMax;
      } catch {}
    }
    for (const a of doc.querySelectorAll(`.nsk-pager a[href^="/post-${postId}-"]`)) {
      const m = a.getAttribute('href')?.match(/\/post-\d+-(\d+)/);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max;
  }

  function createCrossMenu(postId, pageNum, floorNum) {
    const menu = document.createElement('div');
    menu.className = 'comment-menu nsl-cross-menu';
    const mkBtn = (action, text, title) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item';
      btn.dataset.nslAction = action;
      btn.title = title;
      btn.textContent = text;
      return btn;
    };
    const origLink = document.createElement('a');
    origLink.className = 'menu-item';
    origLink.href = `/post-${postId}-${pageNum}#${floorNum}`;
    origLink.title = '跳转原页（可使用原站赞/鸡腿操作）';
    origLink.textContent = `原页 #${floorNum}`;
    menu.append(
      mkBtn('quote', '引用', '引用'),
      mkBtn('reply', '回复', '回复'),
      origLink
    );
    return menu;
  }

  function importCrossNode(raw, postId, pageNum, floorNum) {
    const copy = document.importNode(raw, true);
    copy.querySelectorAll('script').forEach((s) => s.remove());
    copy.querySelectorAll('img').forEach((img) => {
      img.loading = 'lazy';
      img.decoding = 'async';
    });
    copy.dataset.nslCrossPage = '1';
    copy.dataset.nslPage = String(pageNum);
    copy.dataset.nslFloor = String(floorNum);
    const fl = copy.querySelector('.floor-link');
    if (fl && fl.tagName === 'A' && !fl.getAttribute('href')?.includes(`/post-${postId}-`)) {
      fl.setAttribute('href', `/post-${postId}-${pageNum}#${floorNum}`);
    }
    // 原站跨页 SSR 节点仅含 .comment-menu-mount 占位，无 Vue 水合操作栏：补齐轻量原生回复/引用/原页栏
    if (!copy.querySelector(':scope > .comment-menu')) {
      const mount = copy.querySelector(':scope > .comment-menu-mount');
      const menu = createCrossMenu(postId, pageNum, floorNum);
      if (mount) mount.replaceWith(menu);
      else copy.appendChild(menu);
    }
    return copy;
  }

  let crossMenuBound = false;
  function bindCrossMenuDelegate() {
    if (crossMenuBound) return;
    crossMenuBound = true;
    document.addEventListener('click', (e) => {
      const btn = e.target.closest?.('.nsl-cross-menu .menu-item[data-nsl-action]');
      if (!btn || e.button > 0 || e.ctrlKey || e.metaKey) return;
      const li = btn.closest('li.content-item');
      const postId = getPostId();
      if (!li || !postId) return;

      const cm = document.querySelector('#editor .CodeMirror')?.CodeMirror;
      const ta = !cm ? document.querySelector('#editor textarea, .md-editor textarea') : null;
      if (!cm && !ta) {
        toast('未检测到回复编辑器，请先登录');
        return;
      }

      const floorNum = Number(li.dataset.nslFloor) || getFloorNum(li);
      const pageNum = Number(li.dataset.nslPage) || Math.max(1, Math.ceil(floorNum / 10));
      const author = getAuthorName(li) || '用户';
      const url = `${location.origin}/post-${postId}-${pageNum}#${floorNum}`;
      const prefix = `@${author} [#${floorNum}](${url}) `;

      const curVal = cm ? cm.getValue() : ta.value;
      let nextVal = curVal;

      if (btn.dataset.nslAction === 'reply') {
        if (!nextVal.endsWith(prefix)) nextVal += prefix;
      } else if (btn.dataset.nslAction === 'quote') {
        const timeEl = li.querySelector(':scope > .nsk-content-meta-info time');
        const timeStr = (timeEl?.getAttribute('title') || timeEl?.textContent || '').trim();
        const body = li.querySelector(':scope > .post-content');
        const rawText = (body?.innerText || body?.textContent || '').trim();
        const quoteBody = (rawText || '…')
          .split(/\r?\n/)
          .map((line) => `> ${line}`)
          .join('\n') + '\n\n';
        const header = `> ${prefix}${timeStr ? `发布于${timeStr}` : ''}`;
        if (nextVal !== '' && !nextVal.endsWith('\n\n')) {
          nextVal += nextVal.endsWith('\n') ? '\n' : '\n\n';
        }
        nextVal += `${header}\n${quoteBody}`;
      }

      if (cm) {
        cm.setValue(nextVal);
        const last = cm.lastLine();
        cm.setCursor({ line: last, ch: cm.getLine(last).length });
      } else if (ta) {
        ta.value = nextVal;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  }

  function removeThreadBar() {
    document.querySelector('.nsl-thread-bar')?.remove();
    delete document.documentElement.dataset.nslMerged;
  }

  function scheduleCrossPageReplies() {
    const runId = ++crossPageRunId;
    removeThreadBar();
    if (!cfg.nestedComments || pageKind() !== 'post') return;
    bindCrossMenuDelegate();
    const ul = document.querySelector('ul.comments');
    const postId = getPostId();
    if (!ul || !postId) return;

    const pm = location.pathname.match(/^\/post-\d+-(\d+)\/?$/);
    const curPage = pm ? Number(pm[1]) : 1;
    const maxPage = getMaxPostPage(postId, curPage);
    if (maxPage <= 1) return;

    const bar = document.createElement('div');
    bar.className = 'nsl-thread-bar';
    const info = document.createElement('span');
    const actions = document.createElement('span');
    actions.className = 'nsl-thread-bar-actions';
    bar.append(info, actions);
    ul.before(bar);

    const loadedPages = new Set([curPage]);

    function restoreCurrentPageOnly() {
      const curUl = document.querySelector('ul.comments');
      if (!curUl) return;
      delete document.documentElement.dataset.nslMerged;
      nestApplying = true;
      try {
        for (const cp of curUl.querySelectorAll('li.content-item[data-nsl-cross-page="1"]')) cp.remove();
      } finally {
        nestApplying = false;
      }
      loadedPages.clear();
      loadedPages.add(curPage);
      applyNestedComments();
      scheduleFoldComments();
      renderIdleBar();
    }

    async function fetchPageItems(p) {
      const res = await fetch(`/post-${postId}-${p}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return [...doc.querySelectorAll('ul.comments > li.content-item')];
    }

    async function fetchAllRemainingPages() {
      const curUl = document.querySelector('ul.comments');
      if (!curUl) return;
      const myRun = runId;
      let aborted = false;

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'nsl-thread-btn';
      stopBtn.textContent = '停止';
      stopBtn.onclick = () => { aborted = true; };
      actions.replaceChildren(stopBtn);

      const seenFloors = new Set();
      for (const li of curUl.querySelectorAll('li.content-item')) {
        delete li.dataset.nslParentContext;
        const f = getFloorNum(li);
        if (f > 0) seenFloors.add(f);
      }

      const pagesToFetch = [];
      for (let p = 1; p <= maxPage; p++) {
        if (!loadedPages.has(p)) pagesToFetch.push(p);
      }

      let failed = false;
      const allToAdd = [];
      for (let i = 0; i < pagesToFetch.length; i += FULL_THREAD_CONCURRENCY) {
        if (aborted || failed || myRun !== crossPageRunId || !cfg.nestedComments) break;
        const batch = pagesToFetch.slice(i, i + FULL_THREAD_CONCURRENCY);
        info.textContent = `正在加载全帖楼中楼（${loadedPages.size}/${maxPage} 页）…`;
        const results = await Promise.all(
          batch.map((p) =>
            fetchPageItems(p)
              .then((items) => ({ ok: true, p, items }))
              .catch(() => ({ ok: false, p, items: [] }))
          )
        );
        if (aborted || myRun !== crossPageRunId || !cfg.nestedComments) break;
        for (const r of results) {
          if (!r.ok) { failed = true; continue; }
          for (const raw of r.items) {
            const f = getFloorNum(raw);
            if (!f || seenFloors.has(f)) continue;
            allToAdd.push(importCrossNode(raw, postId, r.p, f));
            seenFloors.add(f);
          }
          loadedPages.add(r.p);
        }
        info.textContent = `正在加载全帖楼中楼（${loadedPages.size}/${maxPage} 页）…`;
        if (!failed && i + FULL_THREAD_CONCURRENCY < pagesToFetch.length) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }

      if (myRun !== crossPageRunId || !cfg.nestedComments) return;
      if (allToAdd.length) {
        nestApplying = true;
        try {
          const frag = document.createDocumentFragment();
          for (const n of allToAdd) frag.appendChild(n);
          curUl.appendChild(frag);
        } finally {
          nestApplying = false;
        }
        processLinks(curUl);
        applyNestedComments();
        scheduleFoldComments();
        decorateUsers(curUl);
      }

      const totalCount = curUl.querySelectorAll('li.content-item').length;
      if (loadedPages.size >= maxPage) {
        document.documentElement.dataset.nslMerged = '1';
        info.textContent = `已合并全帖 ${maxPage} 页 · 共 ${totalCount} 条评论`;
        const btnReset = document.createElement('button');
        btnReset.type = 'button';
        btnReset.className = 'nsl-thread-btn';
        btnReset.textContent = '仅看本页';
        btnReset.onclick = restoreCurrentPageOnly;
        actions.replaceChildren(btnReset);
        // 已拉完全部页码时，避免底部自动翻页重复加载
        document.querySelector('.nsl-pager-bar')?.remove();
      } else {
        info.textContent = failed
          ? `加载中断（已合并 ${loadedPages.size}/${maxPage} 页，可能触发限流）`
          : `已停止加载（已合并 ${loadedPages.size}/${maxPage} 页）`;
        const btnResume = document.createElement('button');
        btnResume.type = 'button';
        btnResume.className = 'nsl-thread-btn';
        btnResume.textContent = '继续加载';
        btnResume.onclick = () => fetchAllRemainingPages();
        const btnReset = document.createElement('button');
        btnReset.type = 'button';
        btnReset.className = 'nsl-thread-btn';
        btnReset.textContent = '仅看本页';
        btnReset.onclick = restoreCurrentPageOnly;
        actions.replaceChildren(btnResume, btnReset);
      }
    }

    // 超长帖默认轻量模式：仅补全本页评论显式引用的前置页父楼层（最多 3 页），不自动全量拉取
    async function fetchNeededParentsOnly() {
      const curUl = document.querySelector('ul.comments');
      if (!curUl || curPage <= 1) return;
      const myRun = runId;
      const seenFloors = new Set();
      const currentItems = [...curUl.querySelectorAll('li.content-item')];
      for (const li of currentItems) {
        const f = getFloorNum(li);
        if (f > 0) seenFloors.add(f);
      }
      const neededFloors = new Set();
      const neededPrevPages = new Set();
      for (const li of currentItems) {
        const selfF = getFloorNum(li);
        if (!selfF) continue;
        for (const t of extractTargetFloors(li, selfF, null, postId)) {
          if (t > 0 && !seenFloors.has(t)) {
            neededFloors.add(t);
            let tp = Math.max(1, Math.ceil(t / 10));
            const explicit = li.querySelector(`a[href*="/post-${postId}-"][href$="#${t}"]`);
            const em = explicit?.getAttribute('href')?.match(/\/post-\d+-(\d+)#/);
            if (em) tp = Number(em[1]);
            if (tp >= 1 && tp < curPage) neededPrevPages.add(tp);
          }
        }
      }
      const prevPages = [...neededPrevPages].sort((a, b) => b - a).slice(0, 3);
      if (!prevPages.length) return;

      const toPrepend = [];
      for (let i = 0; i < prevPages.length; i++) {
        if (myRun !== crossPageRunId || !cfg.nestedComments) return;
        const p = prevPages[i];
        try {
          const items = await fetchPageItems(p);
          if (myRun !== crossPageRunId || !cfg.nestedComments) return;
          for (const raw of items) {
            const f = getFloorNum(raw);
            if (!f || seenFloors.has(f) || !neededFloors.has(f)) continue;
            const node = importCrossNode(raw, postId, p, f);
            node.dataset.nslParentContext = '1';
            toPrepend.push(node);
            seenFloors.add(f);
          }
        } catch {}
        if (i + 1 < prevPages.length) await new Promise((r) => setTimeout(r, 120));
      }
      if (toPrepend.length && myRun === crossPageRunId && cfg.nestedComments) {
        nestApplying = true;
        try {
          const frag = document.createDocumentFragment();
          for (const n of toPrepend) frag.appendChild(n);
          curUl.prepend(frag);
        } finally {
          nestApplying = false;
        }
        processLinks(curUl);
        applyNestedComments();
        scheduleFoldComments();
        decorateUsers(curUl);
      }
    }

    function renderIdleBar() {
      const hint = maxPage > 30 ? '（页数较多，按需加载以防卡顿）' : '';
      info.textContent = `当前第 ${curPage}/${maxPage} 页${hint}`;
      const btnLoad = document.createElement('button');
      btnLoad.type = 'button';
      btnLoad.className = 'nsl-thread-btn';
      btnLoad.textContent = `加载全帖楼中楼（共 ${maxPage} 页）`;
      btnLoad.onclick = () => fetchAllRemainingPages();
      actions.replaceChildren(btnLoad);
    }

    if (cfg.fullThreadNested && curPage === 1 && maxPage <= FULL_THREAD_AUTO_MAX) {
      info.textContent = `准备合并全帖楼中楼（共 ${maxPage} 页）…`;
      setTimeout(() => {
        if (runId === crossPageRunId && cfg.nestedComments) fetchAllRemainingPages();
      }, 220);
    } else {
      renderIdleBar();
      setTimeout(() => {
        if (runId === crossPageRunId && cfg.nestedComments) fetchNeededParentsOnly();
      }, 260);
    }
  }

  // 折叠长回复（纯异步 rAF 批量读取，零强制重排）
  let foldRaf = 0;
  function scheduleFoldComments() {
    if (foldRaf) return;
    foldRaf = requestAnimationFrame(() => {
      foldRaf = 0;
      const nodes = [...document.querySelectorAll('ul.comments li.content-item > .post-content')];
      if (!cfg.collapseLong) {
        for (const n of nodes) {
          n.classList.remove('nsl-collapsed');
          delete n.dataset.nslFoldInit;
          const btn = n.nextElementSibling;
          if (btn?.classList.contains('nsl-fold-btn')) btn.remove();
        }
        return;
      }
      // 先批量读，再批量写，彻底杜绝 Layout Thrashing
      const heights = nodes.map((n) => [n, n.scrollHeight]);
      for (const [n, h] of heights) {
        const existingBtn = n.nextElementSibling?.classList.contains('nsl-fold-btn') ? n.nextElementSibling : null;
        if (h <= 360) {
          n.classList.remove('nsl-collapsed');
          delete n.dataset.nslFoldInit;
          existingBtn?.remove();
          continue;
        }
        if (n.dataset.nslFoldInit === '1') continue;
        n.dataset.nslFoldInit = '1';
        n.classList.add('nsl-collapsed');
        const btn = existingBtn || document.createElement('button');
        btn.type = 'button';
        btn.className = 'nsl-fold-btn';
        btn.textContent = '展开回复';
        btn.onclick = () => {
          const collapsed = n.classList.toggle('nsl-collapsed');
          btn.textContent = collapsed ? '展开回复' : '收起回复';
        };
        if (!existingBtn) n.after(btn);
      }
    });
  }

  // 轻量自动加载下一页（滚到底部按需翻页，不并发狂拉 20 页）
  let pagerObserver = null;
  function setupAutoPagination() {
    pagerObserver?.disconnect();
    pagerObserver = null;
    document.querySelector('.nsl-pager-bar')?.remove();
    if (!cfg.autoPagination || pageKind() !== 'post') return;
    if (document.documentElement.dataset.nslMerged === '1') return;

    const ul = document.querySelector('ul.comments');
    const match = location.pathname.match(/^\/post-(\d+)(?:-(\d+))?\/?$/);
    if (!ul || !match) return;

    const postId = match[1];
    let curPage = Number(match[2] || 1);
    let loading = false;
    let done = false;

    let maxPage = getMaxPostPage(postId, curPage);
    if (curPage >= maxPage) return;
    bindCrossMenuDelegate();

    const bar = document.createElement('div');
    bar.className = 'nsl-pager-bar';
    bar.textContent = `滚动加载下一页（第 ${curPage}/${maxPage} 页）`;
    ul.after(bar);

    async function loadNext() {
      if (loading || done || curPage >= maxPage || document.documentElement.dataset.nslMerged === '1') return;
      loading = true;
      const next = curPage + 1;
      bar.textContent = `正在加载第 ${next}/${maxPage} 页…`;
      try {
        const res = await fetch(`/post-${postId}-${next}`, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        maxPage = Math.max(maxPage, getMaxPostPage(postId, next, doc));
        const items = [...doc.querySelectorAll('ul.comments > li.content-item')];
        if (!items.length) {
          done = true;
          bar.textContent = '已加载全部评论';
          return;
        }
        const existingFloors = new Set([...ul.querySelectorAll('li.content-item')].map((x) => getFloorNum(x)).filter(Boolean));
        const frag = document.createDocumentFragment();
        for (const item of items) {
          const f = getFloorNum(item);
          if (f && existingFloors.has(f)) continue;
          frag.appendChild(importCrossNode(item, postId, next, f));
          if (f) existingFloors.add(f);
        }
        nestApplying = true;
        try {
          ul.appendChild(frag);
        } finally {
          nestApplying = false;
        }
        curPage = next;
        processLinks(ul);
        applyNestedComments();
        scheduleFoldComments();
        decorateUsers(ul);
        if (curPage >= maxPage) {
          done = true;
          bar.textContent = `已加载全部 ${maxPage} 页评论`;
        } else {
          bar.textContent = `滚动加载下一页（第 ${curPage}/${maxPage} 页）`;
        }
      } catch (e) {
        bar.textContent = '加载失败，点击重试';
        bar.style.cursor = 'pointer';
        bar.onclick = () => { bar.onclick = null; bar.style.cursor = ''; loadNext(); };
      } finally {
        loading = false;
      }
    }

    pagerObserver = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadNext();
    }, { rootMargin: '300px' });
    pagerObserver.observe(bar);
  }

  /* ===================== 4.5 悬浮回复框 & 回复自动聚焦/跳转 & NodeImage 图床快捷入口 ===================== */
  const NODEIMAGE_URL = 'https://www.nodeimage.com';
  let editorBtnTimer = 0;

  function ensureEditorNodeImageBtn(retry = 0) {
    const editors = document.querySelectorAll('.md-editor');
    if (!editors.length) {
      if (retry < 4) {
        clearTimeout(editorBtnTimer);
        editorBtnTimer = setTimeout(() => ensureEditorNodeImageBtn(retry + 1), 300);
      }
      return;
    }
    for (const ed of editors) {
      if (ed.querySelector('.nsl-nodeimage-btn')) continue;
      const toolbar = ed.querySelector('.mde-toolbar');
      const topicSelect = !toolbar ? ed.querySelector('.topic-select') : null;
      if (!toolbar && !topicSelect) continue;

      const link = document.createElement('a');
      link.className = 'nsl-nodeimage-btn';
      link.href = NODEIMAGE_URL;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = '在新标签页打开 NodeImage 图床';
      link.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>' +
        '<circle cx="8.5" cy="8.5" r="1.5"></circle>' +
        '<polyline points="21 15 16 10 5 21"></polyline>' +
        '</svg><span>图床</span>';

      if (toolbar) {
        const picBtn = toolbar.querySelector('.i-icon-pic, [title="图片"]');
        if (picBtn) picBtn.after(link);
        else toolbar.appendChild(link);
      } else if (topicSelect) {
        topicSelect.prepend(link);
      }
    }
  }

  const replyDockCtrl = (() => {
    const desktopMq = window.matchMedia?.('(min-width:901px) and (min-height:650px)');
    let bound = false;
    let dock = null;
    let rafId = 0;
    let pendingScroll = null;
    const editorObs = new MutationObserver(() => {
      if (dock && dock.node.querySelector('.fullscreen-editor')) restore();
    });

    function findEditor() {
      const all = document.querySelectorAll('.nsk-post-wrapper .md-editor, .md-editor');
      for (const node of all) {
        const tabs = node.querySelector('.tab-select');
        if (!tabs) continue;
        if (!node.querySelector('textarea, .CodeMirror, .cm-editor')) continue;
        if (node.closest('[hidden], .login-notes') || node.querySelector('.fullscreen-editor')) continue;
        const host = node.parentElement?.matches('#editor[data-v-app], #editor') ? node.parentElement : node;
        return { node, tabs, host };
      }
      return null;
    }

    function focusEditor(node) {
      const cmWrap = node.querySelector('.CodeMirror');
      const cm = cmWrap && cmWrap.CodeMirror;
      if (cm && typeof cm.focus === 'function') {
        try {
          cm.focus();
          const last = cm.lastLine();
          cm.setCursor({ line: last, ch: cm.getLine(last).length });
          return;
        } catch {}
      }
      const input = node.querySelector('.CodeMirror textarea, .cm-content, textarea');
      if (input && typeof input.focus === 'function') {
        try { input.focus({ preventScroll: true }); } catch {}
      }
    }

    function restore(focusTrigger = false) {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      editorObs.disconnect();
      pendingScroll = null;
      if (!dock) return;
      const d = dock;
      dock = null;
      d.cancel.remove();
      d.host.classList.remove('nsl-reply-dock', 'nsl-dock-floating');
      d.host.style.removeProperty('--nsl-dock-left');
      d.host.style.removeProperty('--nsl-dock-width');
      if (d.anchor.isConnected) {
        if (d.host.isConnected && d.host.parentNode !== d.anchor.parentNode) {
          d.anchor.replaceWith(d.host);
        } else {
          d.anchor.remove();
        }
      } else {
        d.anchor.remove();
      }
      if (focusTrigger === true && d.trigger?.isConnected) {
        try { d.trigger.focus({ preventScroll: true }); } catch {}
      }
    }

    function inlinePosition(row, host, preferredTop) {
      const r = row.getBoundingClientRect();
      const end = host.getBoundingClientRect().bottom;
      const headerBottom = document.querySelector('#nsk-head')?.getBoundingClientRect().bottom || 0;
      const vp = window.visualViewport;
      const offset = vp?.offsetTop || 0;
      const top = Math.max(headerBottom, offset) + 12;
      const bottom = offset + (vp?.height || window.innerHeight) - 12;
      const target = Math.max(top, Math.min(preferredTop, bottom - Math.max(0, end - r.top)));
      return { left: window.scrollX, top: Math.max(0, window.scrollY + r.top - target) };
    }

    function revealOffset(row) {
      if (!row || !dock) return 0;
      const r = row.getBoundingClientRect();
      const headerBottom = document.querySelector('#nsk-head')?.getBoundingClientRect().bottom || 0;
      const top = Math.max(12, headerBottom + 12);
      const bottom = dock.host.getBoundingClientRect().top - 12;
      const available = bottom - top;
      if (available <= 0) return 0;
      if (r.top < top) return r.top - top;
      return Math.max(0, r.top + Math.min(r.height, available) - bottom);
    }

    function layout() {
      if (!dock) return;
      const d = dock;
      if (
        !d.host.isConnected ||
        !d.anchor.isConnected ||
        (d.row && !d.row.isConnected) ||
        d.path !== location.pathname ||
        d.node.querySelector('.fullscreen-editor')
      ) {
        restore();
        return;
      }
      const floating = !!desktopMq?.matches || !d.row;
      const targetParent = floating ? d.anchor.parentNode : d.row;
      if (!targetParent) { restore(); return; }
      if (d.host.parentNode !== targetParent) {
        if (floating) d.anchor.after(d.host);
        else targetParent.append(d.host);
      }
      d.host.classList.toggle('nsl-dock-floating', floating);
      if (floating) {
        const rect = d.main.getBoundingClientRect();
        d.host.style.setProperty('--nsl-dock-left', `${Math.round(rect.left)}px`);
        d.host.style.setProperty('--nsl-dock-width', `${Math.round(rect.width)}px`);
      }
    }

    function schedule() {
      if (!dock || rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        layout();
        const pos = pendingScroll;
        pendingScroll = null;
        if (dock && pos && pos.floating === (!!desktopMq?.matches || !dock.row)) {
          const target = pos.floating
            ? pos.scroll
            : inlinePosition(dock.row, dock.host, pos.rowTop);
          window.scrollTo({ ...target, behavior: 'instant' });
        }
        if (dock) focusEditor(dock.node);
      });
    }

    function clearPending() { pendingScroll = null; }

    function onClick(e) {
      // 点击提交按钮后自动取消停靠，恢复正常位置（兼容 .topic-select 与 .submit-wrapper）
      if (dock && e.target.closest?.('.topic-select .submit, .topic-select .btn, .topic-select button, .submit-wrapper .btn, .submit-wrapper .submit, .submit-wrapper button')) {
        if (dock.host.contains(e.target)) {
          setTimeout(() => restore(false), 180);
          return;
        }
      }

      const trigger = e.target.closest?.('.comment-menu .menu-item');
      if (!trigger || e.button > 0 || e.ctrlKey || e.metaKey || trigger.matches('[disabled],[aria-disabled="true"]')) return;
      const label = (trigger.title || trigger.textContent || '').trim();
      if (label !== '回复' && label !== '引用') return;

      const found = findEditor();
      if (!found) return;

      // 未开启悬浮回复框时：平滑滚动到底部输入框并聚焦
      if (!cfg.replyDock) {
        if (dock) restore(false);
        requestAnimationFrame(() => {
          found.host.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => focusEditor(found.node), 120);
        });
        return;
      }

      const row = trigger.closest('li.content-item');
      if (dock && (dock.node !== found.node || dock.path !== location.pathname)) restore(false);
      const alreadyFloating = !!dock?.host.classList.contains('nsl-dock-floating');
      const scrollPos = { left: window.scrollX, top: window.scrollY };
      const rowTop = row ? row.getBoundingClientRect().top : 0;

      if (!dock) {
        const main = found.host.closest('.nsk-post-wrapper') || found.host.parentElement;
        if (!main) return;
        const anchor = document.createComment('nsl-editor-anchor');
        found.host.before(anchor);
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'nsl-dock-cancel';
        cancel.textContent = '取消停靠';
        cancel.addEventListener('click', () => restore(true));
        found.tabs.append(cancel);
        dock = { ...found, anchor, cancel, main, row, trigger, path: location.pathname };
        found.host.classList.add('nsl-reply-dock');
        editorObs.observe(found.node.querySelector('#editor-body') || found.node, {
          attributes: true,
          attributeFilter: ['class'],
        });
      } else {
        dock.row = row;
        dock.trigger = trigger;
      }

      layout();
      if (dock) {
        const floating = !!desktopMq?.matches || !row;
        if (floating) {
          if (!alreadyFloating && row) scrollPos.top = window.scrollY + revealOffset(row);
          pendingScroll = { floating: true, scroll: scrollPos };
        } else {
          pendingScroll = { floating: false, rowTop };
        }
        schedule();
        // 兜底再次聚焦，防止原生 Vue 插入 @xxx 后失焦
        const targetNode = dock.node;
        setTimeout(() => { if (dock && dock.node === targetNode) focusEditor(targetNode); }, 80);
      }
    }

    function onKeydown(e) {
      if (!dock || e.key !== 'Escape' || e.isComposing) return;
      if (document.querySelector('dialog[open],[aria-modal="true"]')) return;
      if (!dock.host.contains(e.target)) return;
      e.preventDefault();
      restore(true);
    }

    function bind() {
      if (bound) return;
      bound = true;
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKeydown);
      window.addEventListener('wheel', clearPending, { passive: true });
      window.addEventListener('touchstart', clearPending, { passive: true });
      window.addEventListener('resize', schedule);
      window.addEventListener('popstate', restore);
      desktopMq?.addEventListener?.('change', schedule);
      window.visualViewport?.addEventListener('resize', schedule);
    }

    function unbind() {
      restore(false);
      if (!bound) return;
      bound = false;
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeydown);
      window.removeEventListener('wheel', clearPending);
      window.removeEventListener('touchstart', clearPending);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('popstate', restore);
      desktopMq?.removeEventListener?.('change', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    }

    function sync() {
      if (pageKind() !== 'post') { unbind(); return; }
      bind();
      if (!cfg.replyDock) { restore(false); return; }
      if (dock) {
        if (findEditor()?.node !== dock.node) restore(false);
        else layout();
      }
    }

    return { sync, restore };
  })();

  /* ===================== 5. 自动签到 ===================== */
  function beijingDay() {
    return Math.floor((Date.now() + 28800000) / 86400000);
  }

  function currentUserId() {
    try {
      const uid = unsafeWindow.__config__?.user?.member_id;
      if (uid) return String(uid);
    } catch {}
    const a = document.querySelector('#nsk-right-panel-container .user-card a[href^="/space/"]');
    const m = a?.getAttribute('href')?.match(/^\/space\/(\d+)/);
    return m ? m[1] : null;
  }

  async function runAutoAttendance() {
    if (cfg.attendance === 'off') return;
    const uid = currentUserId();
    if (!uid) return;
    const today = `${uid}:${beijingDay()}`;
    if (GM_getValue(SIGN_KEY, '') === today) return;

    const random = cfg.attendance === 'random';
    try {
      const res = await fetch(`/api/attendance?random=${random}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        GM_setValue(SIGN_KEY, today);
        if (data.success) {
          const gain = data.gain ?? data.message ?? '签到成功';
          toast(`NodeSeek 自动签到成功：${gain}`);
        }
      }
    } catch {}
  }

  /* ===================== 6. 用户等级徽章 & 自定义用户标签 ===================== */
  const LEVEL_TTL = 7 * 86400000;
  let levelCache = null;
  let levelCacheDirty = false;
  let levelSaveTimer = 0;
  const levelQueue = [];
  const levelInflight = new Set();
  let levelActive = 0;

  function getLevelCache() {
    if (!levelCache) {
      try {
        const raw = GM_getValue(LEVELS_KEY, null);
        levelCache = raw && typeof raw === 'object' ? raw : {};
      } catch { levelCache = {}; }
    }
    return levelCache;
  }

  function flushLevelCache() {
    if (levelSaveTimer) { clearTimeout(levelSaveTimer); levelSaveTimer = 0; }
    if (!levelCacheDirty) return;
    levelCacheDirty = false;
    try {
      const cache = getLevelCache();
      const keys = Object.keys(cache);
      if (keys.length > 600) {
        keys.sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0))
          .slice(0, keys.length - 500)
          .forEach((k) => delete cache[k]);
      }
      GM_setValue(LEVELS_KEY, cache);
    } catch {}
  }

  function scheduleSaveLevelCache() {
    levelCacheDirty = true;
    if (levelSaveTimer) return;
    levelSaveTimer = setTimeout(flushLevelCache, 1500);
  }

  window.addEventListener('pagehide', flushLevelCache);

  function calcDays(createdAt) {
    if (!createdAt) return null;
    const ts = typeof createdAt === 'number' ? (createdAt < 1e12 ? createdAt * 1000 : createdAt) : Date.parse(createdAt);
    if (!Number.isFinite(ts) || ts <= 0) return null;
    return Math.max(0, Math.floor((Date.now() - ts) / 86400000));
  }

  function renderLevelBadge(anchor, info) {
    if (!info || typeof info.rank !== 'number') return;
    let badge = anchor.nextElementSibling;
    if (!badge || !badge.classList.contains('nsl-lvl')) {
      badge = document.createElement('span');
      badge.className = 'nsl-lvl';
      anchor.after(badge);
    }
    const lv = Math.max(0, Math.min(6, Math.floor(info.rank)));
    const days = calcDays(info.created_at);
    badge.dataset.lv = String(lv);
    badge.dataset.days = days !== null ? '1' : '0';
    badge.textContent = '';

    const v = document.createElement('span');
    v.className = 'nsl-lvl-val';
    v.textContent = `Lv${lv}`;
    badge.appendChild(v);

    if (days !== null) {
      const d = document.createElement('span');
      d.className = 'nsl-lvl-days';
      d.textContent = `${days}天`;
      badge.appendChild(d);
    }

    const tips = [`等级：Lv${lv}`];
    if (days !== null) tips.push(`加入：${days}天`);
    if (Number.isFinite(info.nPost)) tips.push(`帖子：${info.nPost}`);
    if (Number.isFinite(info.nComment)) tips.push(`评论：${info.nComment}`);
    if (Number.isFinite(info.coin)) tips.push(`鸡腿：${info.coin}`);
    if (Number.isFinite(info.stardust)) tips.push(`星尘/获赞：${info.stardust}`);
    if (Number.isFinite(info.fans)) tips.push(`粉丝：${info.fans}`);
    badge.title = tips.join(' · ');

    // 主楼发帖人信息栏直接展示完整统计（主题 / 评论 / 鸡腿 / 星尘获赞）
    const opMeta = anchor.closest('.nsk-post > .content-item > .nsk-content-meta-info');
    if (opMeta) {
      const infoRow = opMeta.querySelector('.content-info');
      if (infoRow && (Number.isFinite(info.nPost) || Number.isFinite(info.coin))) {
        let stats = infoRow.querySelector('.nsl-op-stats');
        if (!stats) {
          stats = document.createElement('span');
          stats.className = 'nsl-op-stats';
          infoRow.appendChild(stats);
        }
        const parts = [];
        if (Number.isFinite(info.nPost)) parts.push(`<span>帖子 <b>${info.nPost}</b></span>`);
        if (Number.isFinite(info.nComment)) parts.push(`<span>评论 <b>${info.nComment}</b></span>`);
        if (Number.isFinite(info.coin)) parts.push(`<span>鸡腿 <b>${info.coin}</b></span>`);
        if (Number.isFinite(info.stardust)) parts.push(`<span>获赞/星尘 <b>${info.stardust}</b></span>`);
        stats.innerHTML = parts.join('');
      }
    }
  }

  function pumpLevelQueue() {
    while (levelActive < 2 && levelQueue.length) {
      const uid = levelQueue.shift();
      if (levelInflight.has(uid)) continue;
      levelInflight.add(uid);
      levelActive++;
      fetch(`/api/account/getInfo/${uid}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const u = data?.detail;
          if (data?.success && u && typeof u.rank === 'number') {
            const cache = getLevelCache();
            cache[uid] = {
              rank: u.rank,
              created_at: u.created_at || null,
              nPost: Number.isFinite(u.nPost) ? u.nPost : undefined,
              nComment: Number.isFinite(u.nComment) ? u.nComment : undefined,
              coin: Number.isFinite(u.coin) ? u.coin : undefined,
              stardust: Number.isFinite(u.stardust) ? u.stardust : undefined,
              fans: Number.isFinite(u.fans) ? u.fans : undefined,
              ts: Date.now(),
            };
            scheduleSaveLevelCache();
            for (const a of document.querySelectorAll(`a[data-nsl-uid="${uid}"]`)) {
              renderLevelBadge(a, cache[uid]);
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          levelInflight.delete(uid);
          levelActive--;
          if (levelQueue.length) setTimeout(pumpLevelQueue, 120);
          else if (levelActive === 0) flushLevelCache();
        });
    }
  }

  function renderUserTag(anchor, uid, tagsMap) {
    let wrap = anchor.parentElement?.querySelector(`:scope > .nsl-tag-wrap[data-uid="${uid}"]`);
    const label = tagsMap[uid];
    if (!cfg.showUserTags || (!label && pageKind() === 'list')) {
      wrap?.remove();
      return;
    }
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.className = 'nsl-tag-wrap';
      wrap.dataset.uid = uid;
      const afterEl = anchor.nextElementSibling?.classList.contains('nsl-lvl') ? anchor.nextElementSibling : anchor;
      afterEl.after(wrap);
    }
    wrap.textContent = '';
    if (label) {
      const chip = document.createElement('span');
      chip.className = 'nsl-tag';
      chip.textContent = label;
      chip.title = '点击编辑或清空备注标签';
      chip.onclick = (e) => { e.preventDefault(); e.stopPropagation(); editUserTag(uid); };
      wrap.appendChild(chip);
    } else {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'nsl-tag-add';
      add.textContent = '+标签';
      add.onclick = (e) => { e.preventDefault(); e.stopPropagation(); editUserTag(uid); };
      wrap.appendChild(add);
    }
  }

  function editUserTag(uid) {
    const map = loadTags();
    const cur = map[uid] || '';
    const next = prompt(`设置用户 #${uid} 的备注标签（留空则删除）：`, cur);
    if (next === null) return;
    const trimmed = next.trim().slice(0, 24);
    if (trimmed) map[uid] = trimmed;
    else delete map[uid];
    saveTags(map);
  }

  function decorateUsers(scope = document) {
    const kind = pageKind();
    const wantLevels = cfg.showUserLevels && (kind !== 'list' || cfg.showUserLevelsInList);
    if (!wantLevels && !cfg.showUserTags) {
      scope.querySelectorAll('.nsl-lvl, .nsl-tag-wrap').forEach((n) => n.remove());
      return;
    }
    const cache = getLevelCache();
    const tagsMap = loadTags();
    const now = Date.now();
    const selectors = kind === 'list'
      ? '.post-list .info-author a[href^="/space/"]'
      : '.nsk-content-meta-info a.author-name[href^="/space/"], .head-container a[href^="/space/"]';

    for (const a of scope.querySelectorAll(selectors)) {
      const m = a.getAttribute('href')?.match(/^\/space\/(\d+)/);
      if (!m) continue;
      const uid = m[1];
      a.dataset.nslUid = uid;

      if (wantLevels) {
        const rec = cache[uid];
        const isOp = !!a.closest('.nsk-post > .content-item');
        const hasStats = rec && (Number.isFinite(rec.coin) || Number.isFinite(rec.nPost));
        if (rec && now - (rec.ts || 0) < LEVEL_TTL && (!isOp || hasStats)) {
          renderLevelBadge(a, rec);
        } else if (!levelInflight.has(uid) && !levelQueue.includes(uid)) {
          if (rec) renderLevelBadge(a, rec);
          levelQueue.push(uid);
        }
      } else {
        if (a.nextElementSibling?.classList.contains('nsl-lvl')) a.nextElementSibling.remove();
      }
      renderUserTag(a, uid, tagsMap);
    }
    if (wantLevels && levelQueue.length) pumpLevelQueue();
  }

  /* ===================== 7. 侧栏热榜 ===================== */
  let hotBoard = 'realtime';

  function renderHotCard(snapshot) {
    const sidebar = document.querySelector('#nsk-right-panel-container');
    if (!sidebar) return;
    let card = sidebar.querySelector('.nsl-hot');
    if (!cfg.showHotRanking) { card?.remove(); return; }
    if (!snapshot?.boards) return;

    if (!card) {
      card = document.createElement('section');
      card.className = 'nsl-hot';
      const userCard = sidebar.querySelector('.user-card');
      if (userCard) userCard.after(card);
      else sidebar.prepend(card);
    }

    const tabs = [['realtime', '实时'], ['daily', '日榜'], ['weekly', '周榜']];
    const items = snapshot.boards[hotBoard]?.items || [];

    card.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'nsl-hot-head';
    const h4 = document.createElement('h4');
    h4.textContent = '热榜';
    const tabWrap = document.createElement('div');
    tabWrap.className = 'nsl-hot-tabs';
    for (const [key, label] of tabs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.setAttribute('aria-selected', String(hotBoard === key));
      b.onclick = () => { hotBoard = key; renderHotCard(snapshot); };
      tabWrap.appendChild(b);
    }
    head.append(h4, tabWrap);

    const ol = document.createElement('ol');
    ol.className = 'nsl-hot-list';
    for (const item of items.slice(0, 10)) {
      const li = document.createElement('li');
      const rank = document.createElement('span');
      rank.className = 'nsl-hot-rank';
      rank.textContent = String(item.rank);
      const a = document.createElement('a');
      a.href = `/post-${item.post_id}-1`;
      a.textContent = item.title;
      a.title = `${item.title}（回复 ${item.replies} / 浏览 ${item.views}）`;
      li.append(rank, a);
      ol.appendChild(li);
    }
    card.append(head, ol);
  }

  function loadHotRanking() {
    const sidebar = document.querySelector('#nsk-right-panel-container');
    if (!cfg.showHotRanking) { sidebar?.querySelector('.nsl-hot')?.remove(); return; }
    if (!sidebar) return;

    const cached = GM_getValue(HOT_CACHE_KEY, null);
    if (cached?.snapshot) renderHotCard(cached.snapshot);
    if (cached && Date.now() - (cached.ts || 0) < 120000) return;

    GM_xmlhttpRequest({
      method: 'GET',
      url: 'https://api.222556.xyz/v1/rankings.json',
      headers: { Accept: 'application/json' },
      timeout: 8000,
      onload: (res) => {
        if (res.status !== 200) return;
        try {
          const data = JSON.parse(res.responseText);
          if (data?.boards?.realtime) {
            GM_setValue(HOT_CACHE_KEY, { ts: Date.now(), snapshot: data });
            renderHotCard(data);
          }
        } catch {}
      },
    });
  }

  /* ===================== 8. 私信增强（仅 /notification 页按需运行） ===================== */
  function initPmEnhance() {
    if (!cfg.pmEnhance || pageKind() !== 'notification') return;

    const drafts = new Map();
    const stickers = Array.from({ length: 30 }, (_, i) => `ac${String(i + 1).padStart(2, '0')}`);
    let currentPeer = '';

    const peerKey = () => {
      const m = location.hash.match(/[?&]to=(\d+)/);
      return m ? m[1] : '';
    };

    function getTextarea() {
      return document.querySelector('.nsk-notification .message-input textarea.input-area');
    }

    function getCm() {
      return document.querySelector('.nsk-notification .message-input .CodeMirror')?.CodeMirror || null;
    }

    function readText() {
      const cm = getCm();
      if (cm) return cm.getValue();
      return getTextarea()?.value || '';
    }

    function writeText(val) {
      const cm = getCm();
      if (cm) { cm.setValue(val); return; }
      const ta = getTextarea();
      if (ta) {
        ta.value = val;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    function insertText(snippet) {
      const cm = getCm();
      if (cm) { cm.replaceSelection(snippet); cm.focus(); return; }
      const ta = getTextarea();
      if (!ta) return;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? start;
      ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = start + snippet.length;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
    }

    function mountPmTools() {
      const box = document.querySelector('.nsk-notification .message-input');
      if (!box) return;

      const peer = peerKey();
      if (peer && peer !== currentPeer) {
        if (currentPeer) drafts.set(currentPeer, readText());
        currentPeer = peer;
        const saved = drafts.get(peer);
        if (typeof saved === 'string' && saved !== readText()) writeText(saved);
      }

      if (box.querySelector('.nsl-pm-bar')) return;

      const bar = document.createElement('div');
      bar.className = 'nsl-pm-bar';
      const btnPreview = document.createElement('button');
      btnPreview.type = 'button';
      btnPreview.className = 'nsl-pm-btn';
      btnPreview.textContent = '预览内容';
      const btnSticker = document.createElement('button');
      btnSticker.type = 'button';
      btnSticker.className = 'nsl-pm-btn';
      btnSticker.textContent = 'AC娘表情';

      const preview = document.createElement('div');
      preview.className = 'nsl-pm-preview';
      preview.hidden = true;

      const panel = document.createElement('div');
      panel.className = 'nsl-pm-stickers';
      panel.hidden = true;
      for (const code of stickers) {
        const b = document.createElement('button');
        b.type = 'button';
        b.title = `:${code}:`;
        const img = document.createElement('img');
        img.src = `/static/image/sticker/ac/${code.slice(2)}.png`;
        img.alt = code;
        img.loading = 'lazy';
        b.appendChild(img);
        b.onclick = () => { insertText(` :${code}: `); panel.hidden = true; };
        panel.appendChild(b);
      }

      btnPreview.onclick = () => {
        preview.hidden = !preview.hidden;
        if (!preview.hidden) preview.textContent = readText() || '（暂无内容）';
      };
      btnSticker.onclick = () => { panel.hidden = !panel.hidden; };

      box.addEventListener('input', () => {
        if (currentPeer) drafts.set(currentPeer, readText());
        if (!preview.hidden) preview.textContent = readText() || '（暂无内容）';
      });

      bar.append(btnPreview, btnSticker);
      box.prepend(bar, preview, panel);
    }

    const host = document.querySelector('#nsk-frame') || document.body;
    let pmRaf = 0;
    const obs = new MutationObserver(() => {
      if (pmRaf) return;
      pmRaf = requestAnimationFrame(() => { pmRaf = 0; mountPmTools(); });
    });
    obs.observe(host, { childList: true, subtree: true });
    window.addEventListener('hashchange', mountPmTools);
    mountPmTools();
  }

  /* ===================== 9. 轻量原生设置弹窗（<dialog>，无 iframe） ===================== */
  function openSettingsDialog() {
    let dlg = document.getElementById('nsl-settings-dlg');
    if (dlg) { dlg.close(); dlg.remove(); }

    dlg = document.createElement('dialog');
    dlg.id = 'nsl-settings-dlg';
    dlg.className = 'nsl-dialog';

    const rowSwitch = (key, title, desc = '') => `
      <div class="nsl-row">
        <div><strong>${title}</strong>${desc ? `<small>${desc}</small>` : ''}</div>
        <input type="checkbox" data-k="${key}" ${cfg[key] ? 'checked' : ''}>
      </div>`;

    dlg.innerHTML = `
      <div class="nsl-dlg-head">
        <h3>NodeSeek Lite 设置 <small style="font-weight:400;color:var(--nsl-muted)">v${VERSION}</small></h3>
        <button type="button" class="nsl-dlg-close" aria-label="关闭">✕</button>
      </div>
      <div class="nsl-dlg-body">
        <div class="nsl-sec">
          <h4>外观美化</h4>
          <div class="nsl-row">
            <div><strong>颜色主题</strong></div>
            <select data-k="theme">
              <option value="system" ${cfg.theme === 'system' ? 'selected' : ''}>跟随系统</option>
              <option value="light" ${cfg.theme === 'light' ? 'selected' : ''}>浅色</option>
              <option value="dark" ${cfg.theme === 'dark' ? 'selected' : ''}>深色</option>
            </select>
          </div>
          <div class="nsl-row">
            <div><strong>阅读字号</strong><small>同时作用于首页/各板块帖子列表标题、帖子正文与评论</small></div>
            <select data-k="fontSize">
              <option value="14" ${cfg.fontSize === 14 ? 'selected' : ''}>标准 (14px)</option>
              <option value="16" ${cfg.fontSize === 16 ? 'selected' : ''}>舒适 (16px)</option>
              <option value="18" ${cfg.fontSize === 18 ? 'selected' : ''}>大号 (18px)</option>
            </select>
          </div>
          ${rowSwitch('hideAds', '隐藏侧栏广告')}
          ${rowSwitch('hideSignatures', '隐藏帖子与评论签名栏')}
          ${rowSwitch('showHotRanking', '显示侧栏热榜', '支持实时榜、日榜、周榜')}
        </div>
        <div class="nsl-sec">
          <h4>评论增强</h4>
          ${rowSwitch('nestedComments', '轻量楼中楼', '直接缩进原生节点，不重建 Vue 实例，零卡顿')}
          ${rowSwitch('fullThreadNested', '中短帖自动全帖楼中楼（≤ 10 页）', '10 页以内自动后台合并全帖楼中楼；超过 10 页改为顶部按需按钮')}
          ${rowSwitch('replyDock', '悬浮回复框', '点击回复/引用时在底部弹出输入框；关闭后改为自动滚动到底部')}
          ${rowSwitch('autoPagination', '滚动自动加载下一页', '滚到评论底部按需加载，不并发刷爆内存')}
          ${rowSwitch('collapseLong', '自动折叠长回复', '仅折叠评论，不影响主楼正文')}
        </div>
        <div class="nsl-sec">
          <h4>外链与工具</h4>
          ${rowSwitch('directLinks', '外链直达', '跳过 /jump 站内中转页')}
          ${rowSwitch('cleanAff', '清理 AFF 推广参数')}
          <div class="nsl-row" style="display:block">
            <div><strong>保留 AFF 域名白名单</strong><small>每行一个域名，修改后失焦自动保存</small></div>
            <textarea data-k="affWhitelist" placeholder="example.com">${cfg.affWhitelist.join('\n')}</textarea>
          </div>
          <div class="nsl-row">
            <div><strong>自动签到</strong><small>每天首次打开自动领鸡腿</small></div>
            <select data-k="attendance">
              <option value="off" ${cfg.attendance === 'off' ? 'selected' : ''}>关闭</option>
              <option value="fixed" ${cfg.attendance === 'fixed' ? 'selected' : ''}>固定鸡腿 ×5</option>
              <option value="random" ${cfg.attendance === 'random' ? 'selected' : ''}>试试手气</option>
            </select>
          </div>
        </div>
        <div class="nsl-sec">
          <h4>用户与私信</h4>
          ${rowSwitch('showUserLevels', '显示用户等级与注册天数')}
          ${rowSwitch('showUserLevelsInList', '在帖子列表也显示用户等级', '老旧设备建议关闭以减少请求')}
          ${rowSwitch('showUserTags', '自定义用户备注标签', '点击用户名旁 +标签 编辑')}
          ${rowSwitch('pmEnhance', '私信增强', '仅 /notification 页启用：草稿、预览、表情')}
        </div>
      </div>`;

    dlg.querySelector('.nsl-dlg-close').onclick = () => dlg.close();
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('change', (e) => {
      const el = e.target;
      const k = el.dataset?.k;
      if (!k) return;
      if (k === 'affWhitelist') {
        const list = el.value.split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean);
        saveCfg({ affWhitelist: [...new Set(list)] });
        toast('白名单已保存');
      } else if (el.type === 'checkbox') {
        saveCfg({ [k]: el.checked });
      } else if (k === 'fontSize') {
        saveCfg({ fontSize: [14, 16, 18].includes(Number(el.value)) ? Number(el.value) : 14 });
      } else {
        saveCfg({ [k]: el.value });
      }
    });

    document.body.appendChild(dlg);
    dlg.showModal();
  }

  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('⚙️ 打开 NodeSeek Lite 设置', openSettingsDialog);
    }
  } catch {}

  /* ===================== 10. 启动入口（DOMContentLoaded 后执行，零阻塞首屏） ===================== */
  function highlightLeftCategory() {
    const cur = location.pathname.replace(/\/$/, '') || '/';
    for (const a of document.querySelectorAll('#nsk-left-panel-container .category-list a[href]')) {
      try {
        const p = new URL(a.getAttribute('href'), location.origin).pathname.replace(/\/$/, '') || '/';
        a.classList.toggle('nsl-cat-active', p === cur);
      } catch {}
    }
  }

  function cleanupPostModules() {
    crossPageRunId++;
    commentsObserver?.disconnect();
    pagerObserver?.disconnect();
    pagerObserver = null;
    removeThreadBar();
    document.querySelector('.nsl-pager-bar')?.remove();
    replyDockCtrl.sync();
  }

  function refreshAll() {
    applyRootAttrs();
    highlightLeftCategory();
    resetHashScrollState();
    const kind = pageKind();
    processLinks(document);
    if (kind === 'post') {
      applyNestedComments();
      scheduleCrossPageReplies();
      scheduleFoldComments();
      setupAutoPagination();
      replyDockCtrl.sync();
    } else {
      cleanupPostModules();
    }
    ensureEditorNodeImageBtn();
    decorateUsers(document);
    loadHotRanking();
  }

  listeners.add((type, keys) => {
    if (type === 'tags') {
      decorateUsers(document);
      return;
    }
    if (!Array.isArray(keys) || !keys.length) {
      refreshAll();
      return;
    }
    const changed = new Set(keys);
    const kind = pageKind();

    // 主题/字号/隐藏广告/隐藏签名已由 applyRootAttrs() 通过根属性生效，无需重建 DOM
    if (changed.has('directLinks') || changed.has('cleanAff') || changed.has('affWhitelist')) {
      processLinks(document, true);
    }
    if (kind === 'post') {
      if (changed.has('nestedComments') || changed.has('fullThreadNested')) {
        applyNestedComments();
        scheduleCrossPageReplies();
        scheduleFoldComments();
        setupAutoPagination();
      } else {
        if (changed.has('collapseLong')) scheduleFoldComments();
        if (changed.has('autoPagination')) setupAutoPagination();
      }
      if (changed.has('replyDock')) replyDockCtrl.sync();
    }
    if (changed.has('showUserLevels') || changed.has('showUserLevelsInList') || changed.has('showUserTags')) {
      decorateUsers(document);
    }
    if (changed.has('showHotRanking')) loadHotRanking();
    if (changed.has('attendance') && cfg.attendance !== 'off') runAutoAttendance();
  });

  let lastRoutePath = location.pathname;
  let routeTimer = 0;
  function onRouteChange() {
    if (location.pathname === lastRoutePath) return;
    lastRoutePath = location.pathname;
    clearTimeout(routeTimer);
    routeTimer = setTimeout(() => {
      refreshAll();
      // 若 Vue 异步换页 DOM 稍晚渲染，额外补一次轻量整理
      setTimeout(() => {
        if (pageKind() === 'post') {
          applyNestedComments();
          decorateUsers(document);
        }
      }, 350);
    }, 150);
  }

  function hookHistoryRoutes() {
    try {
      const wrap = (fn) => function (...args) {
        const ret = fn.apply(this, args);
        onRouteChange();
        return ret;
      };
      if (history.pushState) history.pushState = wrap(history.pushState);
      if (history.replaceState) history.replaceState = wrap(history.replaceState);
      window.addEventListener('popstate', onRouteChange);
    } catch {}
  }

  function boot() {
    if (!cssReady) cssReady = injectCss();
    hookHistoryRoutes();
    refreshAll();
    initPmEnhance();
    // 签到延后 1.5s，避免抢占首屏网络与主线程
    setTimeout(runAutoAttendance, 1500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
