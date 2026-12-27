/**
 * Pre-compiled static CSS for the Beacon UK Charity Campaign & Appeals theme.
 * Bold hero banners, fundraising appeal highlights, prominent Donate & Gift Aid CTAs,
 * WCAG 2.1 AA/AAA contrast, 320px reflow, prefers-reduced-motion,
 * native CSP-safe <progress>, and full 8-block builder styles.
 */
export const BEACON_THEME_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{font-size:100%;line-height:1.6;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ks-surface);color:var(--ks-ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100vh;display:flex;flex-direction:column;overflow-wrap:break-word}
h1,h2,h3,h4,h5,h6{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-weight:800;line-height:1.2;margin:0 0 .75rem;color:var(--ks-ink);letter-spacing:-0.02em}
h1{font-size:clamp(2rem,4.5vw,3rem)}
h2{font-size:clamp(1.45rem,2.8vw,2rem);margin-top:2.25rem}
h3{font-size:1.2rem}
h4{font-size:1.05rem}
p{margin:0 0 1rem;max-width:66ch}
a{color:var(--ks-primary);text-underline-offset:3px;text-decoration-thickness:2px}
a:hover{text-decoration-thickness:3px}
a:focus-visible,button:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:3px solid var(--ks-focus);outline-offset:2px;box-shadow:0 0 0 5px var(--ks-ink);border-radius:3px}
img{max-width:100%;height:auto;display:block}
.ks-skip{position:absolute;left:-9999px;top:0;background:var(--ks-focus);color:#111827;padding:.8rem 1.25rem;font-weight:800;z-index:1000;text-decoration:none}
.ks-skip:focus{left:0}
.ks-container{width:100%;max-width:72rem;margin:0 auto;padding:0 clamp(.75rem,3vw,1.25rem)}
.ks-preview-bar{background:#111827;color:#FFDD00;padding:.6rem 0;border-bottom:3px solid #FFDD00;font-size:.95rem}
.ks-preview-inner{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;justify-content:space-between}
.ks-preview-btn{background:#FFDD00;color:#111827;border:2px solid #111827;padding:.35rem .85rem;font-weight:700;cursor:pointer;border-radius:6px;font-size:.9rem}
.ks-header{background:var(--ks-surface);border-bottom:3px solid var(--ks-primary);padding:1rem 0}
.ks-header-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem}
.ks-brand{display:flex;align-items:center;gap:.75rem;text-decoration:none;color:var(--ks-primary);font-weight:800;font-size:1.35rem}
.ks-brand img{height:46px;width:auto}
.ks-nav{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem 1.05rem}
.ks-nav a{text-decoration:none;font-weight:700;padding:.4rem .3rem;color:var(--ks-ink)}
.ks-nav a[aria-current="page"]{color:var(--ks-primary);border-bottom:3px solid var(--ks-accent)}
.ks-btn{display:inline-flex;align-items:center;gap:.45rem;background:var(--ks-primary);color:var(--ks-primary-ink);padding:.7rem 1.35rem;border-radius:8px;text-decoration:none;font-weight:800;border:2px solid transparent}
.ks-btn:hover{filter:brightness(1.08)}
.ks-btn-accent{background:var(--ks-accent);color:var(--ks-accent-ink);box-shadow:0 3px 0 rgba(17,24,39,.25)}
.ks-btn-outline{background:var(--ks-surface);color:var(--ks-primary);border-color:var(--ks-primary)}
.ks-lang{display:flex;flex-wrap:wrap;gap:.5rem;font-size:.88rem;align-items:center}
.ks-lang a{padding:.22rem .5rem;border-radius:6px;border:1px solid var(--ks-border);text-decoration:none;font-weight:700}
.ks-lang a[aria-current="true"]{background:var(--ks-primary);color:var(--ks-primary-ink);border-color:var(--ks-primary)}
main{flex:1;padding:2.25rem 0 3.75rem}
.ks-hero,.ks-block-hero{background:var(--ks-primary);color:var(--ks-primary-ink);border-radius:14px;padding:clamp(1.5rem,4.5vw,3.25rem);margin-bottom:2.5rem}
.ks-hero h1,.ks-block-hero h2,.ks-hero h2,.ks-block-hero h1{color:var(--ks-primary-ink)}
.ks-hero .ks-hero-lead,.ks-block-hero .ks-hero-lead{color:var(--ks-primary-ink);opacity:.95}
.ks-hero .ks-btn:not(.ks-btn-accent),.ks-block-hero .ks-btn:not(.ks-btn-accent){background:var(--ks-surface);color:var(--ks-primary);border-color:var(--ks-surface)}
.ks-hero .ks-btn-outline,.ks-block-hero .ks-btn-outline{background:transparent;color:var(--ks-primary-ink);border-color:var(--ks-primary-ink)}
.ks-block-hero-media{margin-top:1.5rem;border-radius:10px;overflow:hidden;border:2px solid var(--ks-surface)}
.ks-hero-lead{font-size:1.18rem;color:var(--ks-ink-muted);margin-bottom:1.35rem}
.ks-hero-actions{display:flex;flex-wrap:wrap;gap:.85rem}
.ks-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));gap:1.35rem;margin-top:1.1rem}
.ks-card{background:var(--ks-surface);border:1px solid var(--ks-border);border-top:4px solid var(--ks-accent);border-radius:12px;padding:1.35rem;display:flex;flex-direction:column;gap:.55rem;box-shadow:0 2px 8px rgba(17,24,39,.05)}
.ks-card img{border-radius:8px;aspect-ratio:16/10;object-fit:cover;margin-bottom:.45rem}
.ks-meta{font-size:.88rem;color:var(--ks-ink-muted)}
.ks-badge{display:inline-block;font-size:.8rem;font-weight:800;padding:.2rem .6rem;border-radius:999px;background:var(--ks-surface-alt);color:var(--ks-primary);border:1px solid var(--ks-primary);width:fit-content}
.ks-badge-urgent{background:var(--ks-accent);color:var(--ks-accent-ink);border-color:transparent}
.ks-giftaid-badge{display:inline-block;font-size:.86rem;font-weight:800;padding:.25rem .7rem;border-radius:999px;background:var(--ks-surface);color:var(--ks-accent);border:2px solid var(--ks-accent);width:fit-content;margin-bottom:.75rem}
.ks-prose{max-width:66ch}
.ks-prose ul,.ks-prose ol{padding-left:1.5rem;margin:0 0 1rem}
.ks-prose blockquote{border-left:5px solid var(--ks-accent);margin:1.25rem 0;padding:.3rem 0 .3rem 1rem;color:var(--ks-ink-muted)}
.ks-prose table{width:100%;border-collapse:collapse;margin:1rem 0;display:block;overflow-x:auto}
.ks-prose th,.ks-prose td{border:1px solid var(--ks-border);padding:.55rem .75rem;text-align:left}
progress.ks-progress{display:block;width:100%;height:14px;appearance:none;-webkit-appearance:none;background:var(--ks-surface-alt);border:1px solid var(--ks-border);border-radius:999px;overflow:hidden;margin:.5rem 0}
progress.ks-progress::-webkit-progress-bar{background:var(--ks-surface-alt);border-radius:999px}
progress.ks-progress::-webkit-progress-value{background:var(--ks-accent);border-radius:999px}
progress.ks-progress::-moz-progress-bar{background:var(--ks-accent);border-radius:999px}
.ks-block{margin:2.5rem 0}
.ks-block:first-child{margin-top:0}
.ks-block-cta{background:var(--ks-surface-alt);border:2px solid var(--ks-primary);border-radius:14px;padding:clamp(1.35rem,3.5vw,2.25rem)}
.ks-cta-donate{border-color:var(--ks-accent);background:var(--ks-surface-alt)}
.ks-cta-get_help{border-color:var(--ks-primary);background:var(--ks-surface)}
.ks-stats-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:1.1rem;margin:1.1rem 0 0;padding:0}
.ks-stat-item{background:var(--ks-surface-alt);border:1px solid var(--ks-border);border-top:4px solid var(--ks-primary);border-radius:12px;padding:1.35rem;display:flex;flex-direction:column;gap:.25rem}
.ks-stat-value{font-size:clamp(1.9rem,3.5vw,2.5rem);font-weight:800;color:var(--ks-accent);margin:0;order:-1}
.ks-stat-label{font-weight:700;color:var(--ks-ink);margin:0}
.ks-stat-context{font-size:.88rem;color:var(--ks-ink-muted);margin:0}
.ks-faq-list{display:flex;flex-direction:column;gap:.8rem;margin-top:1.1rem}
.ks-faq-item{background:var(--ks-surface);border:1px solid var(--ks-border);border-radius:10px;padding:.9rem 1.15rem}
.ks-faq-item summary{font-weight:700;cursor:pointer;color:var(--ks-ink);padding:.15rem 0}
.ks-faq-item[open] summary{margin-bottom:.65rem;color:var(--ks-primary)}
.ks-doc-list{list-style:none;padding:0;margin:1.1rem 0 0;display:flex;flex-direction:column;gap:.85rem}
.ks-doc-item{background:var(--ks-surface);border:1px solid var(--ks-border);border-radius:10px;padding:1rem 1.25rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem 1.25rem}
.ks-doc-meta{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.25rem}
.ks-contact-list{list-style:none;padding:0;margin:.75rem 0 0;display:flex;flex-direction:column;gap:.5rem}
.ks-footer{background:var(--ks-surface-alt);border-top:3px solid var(--ks-primary);padding:2.5rem 0;font-size:.92rem;color:var(--ks-ink-muted)}
.ks-footer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1.5rem;margin-bottom:1.5rem}
.ks-footer h2{font-size:1.02rem;margin:0 0 .5rem;color:var(--ks-ink)}
.ks-footer ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:.35rem}
.ks-footer-note{margin-bottom:.75rem;color:var(--ks-ink);font-weight:600}
.ks-legal{border-top:1px solid var(--ks-border);padding-top:1rem;font-size:.85rem}
.ks-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ks-breadcrumb{margin:0 0 1.25rem;font-size:.94rem}
.ks-breadcrumb ol{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .55rem}
.ks-breadcrumb li+li::before{content:"/";margin-right:.55rem;color:var(--ks-ink-muted)}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`.trim();
