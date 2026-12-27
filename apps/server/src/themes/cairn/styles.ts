/**
 * Pre-compiled static CSS for the Cairn UK Charity theme.
 * Zero external font CDN requests (UK GDPR privacy-by-default),
 * responsive down to 320px (WCAG 1.4.10), prefers-reduced-motion compliant,
 * and high-visibility keyboard focus outlines.
 */
export const CAIRN_THEME_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{font-size:100%;line-height:1.6;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ks-surface);color:var(--ks-ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100vh;display:flex;flex-direction:column}
h1,h2,h3,h4{font-family:Georgia,"Iowan Old Style","Palatino Linotype",Palatino,serif;line-height:1.25;margin:0 0 .75rem;color:var(--ks-ink)}
h1{font-size:clamp(1.85rem,4vw,2.75rem)}
h2{font-size:clamp(1.35rem,2.6vw,1.85rem);margin-top:2rem}
h3{font-size:1.15rem}
p{margin:0 0 1rem;max-width:68ch}
a{color:var(--ks-primary);text-underline-offset:3px;text-decoration-thickness:1.5px}
a:hover{text-decoration-thickness:2.5px}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--ks-focus);outline-offset:2px;box-shadow:0 0 0 5px var(--ks-ink);border-radius:2px}
img{max-width:100%;height:auto;display:block}
.ks-skip{position:absolute;left:-9999px;top:0;background:var(--ks-focus);color:#111827;padding:.75rem 1.25rem;font-weight:700;z-index:1000;text-decoration:none}
.ks-skip:focus{left:0}
.ks-container{width:100%;max-width:68rem;margin:0 auto;padding:0 1.25rem}
.ks-preview-bar{background:#111827;color:#FFDD00;padding:.6rem 0;border-bottom:3px solid #FFDD00;font-size:.95rem}
.ks-preview-inner{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;justify-content:space-between}
.ks-preview-btn{background:#FFDD00;color:#111827;border:2px solid #111827;padding:.35rem .85rem;font-weight:700;cursor:pointer;border-radius:4px;font-size:.9rem}
.ks-header{background:var(--ks-surface);border-bottom:1px solid var(--ks-border);padding:1rem 0}
.ks-header-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem}
.ks-brand{display:flex;align-items:center;gap:.75rem;text-decoration:none;color:var(--ks-ink);font-family:Georgia,serif;font-weight:700;font-size:1.3rem}
.ks-brand img{height:44px;width:auto}
.ks-nav{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem 1rem}
.ks-nav a{text-decoration:none;font-weight:600;padding:.35rem .25rem;color:var(--ks-ink)}
.ks-nav a[aria-current="page"]{color:var(--ks-primary);border-bottom:3px solid var(--ks-primary)}
.ks-btn{display:inline-flex;align-items:center;gap:.4rem;background:var(--ks-primary);color:var(--ks-primary-ink);padding:.6rem 1.15rem;border-radius:6px;text-decoration:none;font-weight:700;border:2px solid transparent}
.ks-btn:hover{filter:brightness(1.08)}
.ks-btn-accent{background:var(--ks-accent);color:var(--ks-accent-ink)}
.ks-btn-outline{background:transparent;color:var(--ks-primary);border-color:var(--ks-primary)}
.ks-lang{display:flex;gap:.5rem;font-size:.88rem;align-items:center}
.ks-lang a{padding:.2rem .45rem;border-radius:4px;border:1px solid var(--ks-border);text-decoration:none}
.ks-lang a[aria-current="true"]{background:var(--ks-primary);color:var(--ks-primary-ink);border-color:var(--ks-primary)}
main{flex:1;padding:2.25rem 0 3.5rem}
.ks-hero{background:var(--ks-surface-alt);border:1px solid var(--ks-border);border-radius:12px;padding:clamp(1.5rem,4vw,3rem);margin-bottom:2.25rem}
.ks-hero-lead{font-size:1.15rem;color:var(--ks-ink-muted);margin-bottom:1.25rem}
.ks-hero-actions{display:flex;flex-wrap:wrap;gap:.75rem}
.ks-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));gap:1.25rem;margin-top:1rem}
.ks-card{background:#FFFFFF;border:1px solid var(--ks-border);border-radius:10px;padding:1.25rem;display:flex;flex-direction:column;gap:.5rem}
.ks-card img{border-radius:6px;aspect-ratio:16/10;object-fit:cover;margin-bottom:.4rem}
.ks-meta{font-size:.88rem;color:var(--ks-ink-muted)}
.ks-badge{display:inline-block;font-size:.8rem;font-weight:700;padding:.15rem .55rem;border-radius:999px;background:var(--ks-surface-alt);color:var(--ks-ink);border:1px solid var(--ks-border);width:fit-content}
.ks-badge-urgent{background:var(--ks-accent);color:var(--ks-accent-ink);border-color:transparent}
.ks-prose{max-width:68ch}
.ks-prose ul,.ks-prose ol{padding-left:1.5rem;margin:0 0 1rem}
.ks-prose blockquote{border-left:4px solid var(--ks-primary);margin:1.25rem 0;padding:.25rem 0 .25rem 1rem;color:var(--ks-ink-muted)}
.ks-progress{height:10px;background:var(--ks-surface-alt);border-radius:999px;overflow:hidden;border:1px solid var(--ks-border);margin:.4rem 0}
.ks-progress-bar{height:100%;background:var(--ks-primary)}
.ks-footer{background:var(--ks-surface-alt);border-top:1px solid var(--ks-border);padding:2.25rem 0;font-size:.92rem;color:var(--ks-ink-muted)}
.ks-footer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1.5rem;margin-bottom:1.5rem}
.ks-footer h2{font-size:1rem;margin:0 0 .5rem;color:var(--ks-ink)}
.ks-footer ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:.35rem}
.ks-legal{border-top:1px solid var(--ks-border);padding-top:1rem;font-size:.85rem}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`.trim();
